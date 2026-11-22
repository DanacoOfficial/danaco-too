# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Rozmowy: zapis wiadomości, tury z procesem modelu, strumień odpowiedzi (chat.chunk / chat.end).

Jedna tura naraz na rozmowę (blokada na rozmowę). Wiadomość użytkownika jest poleceniem właściciela (tura
owner_initiated): model ma narzędzia i je wywołuje, a rdzeń wykonuje je w pętli (model → rdzeń wykonuje → wynik →
model). Narzędzia działają WYŁĄCZNIE w turach rozpoczętych poleceniem właściciela (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedyne zabezpieczenie, które zostaje”); automatyczne
przetwarzanie treści osób trzecich odbywa się bez narzędzi w innych ścieżkach (klasyfikator, szkice).
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import asyncpg

from .audit import AuditLog
from .config import Config
from .db import iso
from .errors import ApiError
from .hub import EventHub
from .modelgate import ModelGate, ModelPolicyError, ModelUnavailable, wymagaj_bramy
from .narzedzia import WykonawcaNarzedzi

dziennik = logging.getLogger("danaco_too.conversation")

LIMIT_WIADOMOSCI = 20_000  # prompt = tekst użytkownika; instrukcje systemowe zawiera miejsce modelu
MAKS_WYWOLAN_NARZEDZI = 8  # limit iteracji pętli wywołań narzędzi w jednej turze właściciela


def opis_rozmowy(w: asyncpg.Record) -> dict[str, Any]:
    return {
        "conversationId": str(w["id"]), "title": w["title"], "createdAt": iso(w["created_at"]),
        "updatedAt": iso(w["updated_at"]),
    }  # fmt: skip


def opis_wiadomosci(w: asyncpg.Record) -> dict[str, Any]:
    return {
        "messageId": str(w["id"]), "seq": int(w["seq"]), "role": w["role"], "text": w["content"],
        "status": w["status"], "createdAt": iso(w["created_at"]),
    }  # fmt: skip


class ConversationService:
    def __init__(
        self, pula: asyncpg.Pool, konfiguracja: Config, hub: EventHub, audyt: AuditLog, brama: ModelGate | None,
        narzedzia: WykonawcaNarzedzi | None = None,
    ) -> None:  # fmt: skip
        self.pula = pula
        self.konfiguracja = konfiguracja
        self.hub = hub
        self.audyt = audyt
        self.brama = brama
        # wykonawca narzędzi modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”); używany WYŁĄCZNIE w turach właściciela (chat.message z urządzenia)
        self.narzedzia = narzedzia
        self._blokady: dict[str, asyncio.Lock] = {}
        self._zadania: set[asyncio.Task[None]] = set()
        # rozmowa → tura, która zdobyła blokadę (trwa proces modelu) i tury czekające na blokadę; obie grupy da się przerwać
        self._aktywne: dict[str, asyncio.Task[None]] = {}
        self._oczekujace: dict[str, set[asyncio.Task[None]]] = {}
        # zadania przerwane przez użytkownika (cancel); znacznik jest per zadanie, więc zamknięcie usługi
        # (shutdown anuluje zadania bez znacznika) nie jest brane za przerwanie użytkownika
        self._przerwane: set[asyncio.Task[None]] = set()
        # wywoływane po zakończonej turze: (conversation_id, tekst użytkownika, odpowiedź); błąd nie psuje tury
        self.po_turze: Callable[[str, str, str], Awaitable[None]] | None = None

    # --- rozmowy i historia ---------------------------------------------------------------------------------

    async def create(self, device_id: str, title: str | None) -> asyncpg.Record:
        return await self.pula.fetchrow(
            "INSERT INTO conversations (device_id, title) VALUES ($1, $2) RETURNING *",
            uuid.UUID(device_id), title.strip()[:120] if title else None,
        )  # fmt: skip

    async def list(self, limit: int = 50) -> list[asyncpg.Record]:
        return await self.pula.fetch("SELECT * FROM conversations ORDER BY updated_at DESC LIMIT $1", max(1, min(limit, 200)))

    async def get(self, conversation_id: str) -> asyncpg.Record:
        try:
            identyfikator = uuid.UUID(conversation_id)
        except ValueError as blad:
            raise ApiError("E_NOT_FOUND") from blad
        wiersz = await self.pula.fetchrow("SELECT * FROM conversations WHERE id = $1", identyfikator)
        if wiersz is None:
            raise ApiError("E_NOT_FOUND")
        return wiersz

    async def history(self, conversation_id: str, after: int = 0, limit: int = 50) -> tuple[list[asyncpg.Record], bool]:
        await self.get(conversation_id)
        limit = max(1, min(limit, 200))
        wiersze = await self.pula.fetch(
            "SELECT * FROM messages WHERE conversation_id = $1 AND seq > $2 ORDER BY seq LIMIT $3",
            uuid.UUID(conversation_id), after, limit + 1,
        )  # fmt: skip
        return wiersze[:limit], len(wiersze) > limit

    # --- wysłanie wiadomości ----------------------------------------------------------------------------------

    async def send(self, conversation_id: str, device_id: str, text: str, client_id: str | None) -> tuple[asyncpg.Record, bool]:
        """Zapisuje wiadomość użytkownika (idempotentnie po client_id) i uruchamia turę modelu w tle."""
        rozmowa = await self.get(conversation_id)
        tresc = text.strip()
        if not tresc or len(tresc) > LIMIT_WIADOMOSCI:
            raise ApiError("E_BAD_REQUEST", f"Wiadomość musi mieć od 1 do {LIMIT_WIADOMOSCI} znaków.")
        wymagaj_bramy(self.brama)  # bez dostępu do modelu wiadomość nie jest przyjmowana (brak cichej utraty)
        id_rozmowy = rozmowa["id"]
        try:
            wiersz = await self.pula.fetchrow(
                "INSERT INTO messages (conversation_id, role, content, client_id, device_id)"
                " VALUES ($1, 'user', $2, $3, $4) RETURNING *",
                id_rozmowy, tresc, client_id, uuid.UUID(device_id),
            )  # fmt: skip
        except asyncpg.UniqueViolationError:
            istniejaca = await self.pula.fetchrow(
                "SELECT * FROM messages WHERE conversation_id = $1 AND client_id = $2", id_rozmowy, client_id
            )
            return istniejaca, True
        await self.pula.execute("UPDATE conversations SET updated_at = now() WHERE id = $1", id_rozmowy)
        self._uruchom_ture(str(id_rozmowy), tresc, client_id, device_id)
        return wiersz, False

    def _uruchom_ture(self, conversation_id: str, prompt: str, client_id: str | None, device_id: str) -> asyncio.Task[None]:
        zadanie = asyncio.create_task(self._tura(conversation_id, prompt, client_id, device_id))
        self._zadania.add(zadanie)
        self._oczekujace.setdefault(conversation_id, set()).add(zadanie)  # do czasu zdobycia blokady rozmowy
        zadanie.add_done_callback(lambda z, k=conversation_id: self._zakoncz_zadanie(k, z))
        return zadanie

    def _zakoncz_zadanie(self, conversation_id: str, zadanie: asyncio.Task[None]) -> None:
        self._zadania.discard(zadanie)
        self._przerwane.discard(zadanie)
        if self._aktywne.get(conversation_id) is zadanie:
            del self._aktywne[conversation_id]
        oczekujace = self._oczekujace.get(conversation_id)
        if oczekujace is not None:
            oczekujace.discard(zadanie)
            if not oczekujace:
                del self._oczekujace[conversation_id]

    def cancel(self, conversation_id: str) -> bool:
        """Przerywa turę aktywną (proces modelu jest zabijany) i tury czekające na blokadę rozmowy.

        Zwraca False, gdy nic nie trwa. Każda przerwana tura sama zamyka swoją odpowiedź (`chat.end` z reason=interrupted).
        """
        kandydaci = list(self._oczekujace.get(conversation_id, ()))
        aktywne = self._aktywne.get(conversation_id)
        if aktywne is not None:
            kandydaci.append(aktywne)
        przerwano = False
        for zadanie in kandydaci:
            if zadanie.done() or zadanie in self._przerwane:
                continue
            self._przerwane.add(zadanie)
            zadanie.cancel()
            przerwano = True
        return przerwano

    async def wait_idle(self) -> None:
        """Czeka na zakończenie trwających tur (testy i zamykanie usługi)."""
        while self._zadania:
            await asyncio.gather(*list(self._zadania), return_exceptions=True)

    async def shutdown(self) -> None:
        for zadanie in list(self._zadania):
            zadanie.cancel()
        await asyncio.gather(*list(self._zadania), return_exceptions=True)

    # --- tura ---------------------------------------------------------------------------------------------------

    async def _tura(self, conversation_id: str, prompt: str, client_id: str | None, device_id: str) -> None:
        zadanie = asyncio.current_task()
        assert zadanie is not None
        blokada = self._blokady.setdefault(conversation_id, asyncio.Lock())
        try:
            async with blokada:  # tura czekająca na blokadę też da się przerwać (CancelledError już tutaj)
                self._aktywne[conversation_id] = zadanie
                oczekujace = self._oczekujace.get(conversation_id)
                if oczekujace is not None:
                    oczekujace.discard(zadanie)
                await self._wykonaj_ture(conversation_id, prompt, client_id, device_id)
        except asyncio.CancelledError:
            if zadanie not in self._przerwane:
                raise  # zamknięcie usługi
            # przerwanie przez użytkownika poza pętlą strumienia (czekanie na blokadę, start procesu modelu):
            # zamknij odpowiedź tak samo jak przerwanie w trakcie strumienia
            self._przerwane.discard(zadanie)
            zadanie.uncancel()
            await self.audyt.record(f"device:{device_id}", "model.call", "change", "interrupted",
                                    params={"place": self.konfiguracja.model_place, "chunks": 0},
                                    conversation_id=conversation_id)  # fmt: skip
            self.hub.publish("chat.end", conversation_id,
                             {"conversationId": conversation_id, "reason": "interrupted", "chunks": 0},
                             correlation_id=client_id)  # fmt: skip
        except Exception:  # noqa: BLE001 - tura w tle nie może przerwać usługi; błąd trafia do klienta i audytu
            dziennik.exception("błąd tury rozmowy", extra={"conversation": conversation_id})
            self._blad(conversation_id, client_id, "E_INTERNAL")
            self.hub.publish("chat.end", conversation_id,
                             {"conversationId": conversation_id, "reason": "failed", "chunks": 0})  # fmt: skip

    def _blad(self, conversation_id: str, client_id: str | None, kod: str) -> None:
        blad = ApiError(kod)
        self.hub.publish("error", conversation_id, blad.as_payload(), status="error", correlation_id=client_id)

    async def _wykonaj_ture(self, conversation_id: str, prompt: str, client_id: str | None, device_id: str) -> None:
        brama = wymagaj_bramy(self.brama)
        rozmowa = await self.get(conversation_id)
        fragmenty: list[str] = []
        indeks = 0
        powod = "complete"
        wynik: dict[str, Any] = {}
        narzedzia_audyt: list[str] | None = None
        narzedzia_uzyte: list[str] = []
        odrzucono: str | None = None
        kod_bledu: str | None = None
        # tura właściciela: model ma narzędzia (owner_initiated=True); pętla wywołań: model → rdzeń wykonuje → wynik → model
        sesja_modelu = rozmowa["model_session_id"]
        biezacy_prompt = prompt
        try:
            iteracja = 0
            while True:
                wywolania: list[dict[str, Any]] = []
                delty_w_przebiegu = False
                async for zdarzenie in brama.run(
                    conversation_id=conversation_id, prompt=biezacy_prompt,
                    resume_session=sesja_modelu, owner_initiated=True,
                ):  # fmt: skip
                    if zdarzenie.kind == "init":
                        narzedzia_audyt = list(zdarzenie.data.get("tools", []))
                    elif zdarzenie.kind == "delta":
                        delty_w_przebiegu = True
                        fragmenty.append(zdarzenie.text)
                        self.hub.publish(
                            "chat.chunk", conversation_id,
                            {"conversationId": conversation_id, "index": indeks, "text": zdarzenie.text},
                            correlation_id=client_id,
                        )  # fmt: skip
                        indeks += 1
                    elif zdarzenie.kind == "final" and not delty_w_przebiegu and zdarzenie.text:
                        # odpowiedź bez strumienia fragmentów: jeden fragment z tekstem końcowym
                        fragmenty.append(zdarzenie.text)
                        self.hub.publish(
                            "chat.chunk", conversation_id,
                            {"conversationId": conversation_id, "index": indeks, "text": zdarzenie.text},
                            correlation_id=client_id,
                        )  # fmt: skip
                        indeks += 1
                    elif zdarzenie.kind == "tool_use":
                        wywolania.append(zdarzenie.data)
                    elif zdarzenie.kind == "rejected":
                        odrzucono = str(zdarzenie.data.get("reason"))
                    elif zdarzenie.kind == "result":
                        wynik = zdarzenie.data
                        if wynik.get("session_id"):
                            sesja_modelu = str(wynik["session_id"])
                if not wywolania or self.narzedzia is None:
                    break
                iteracja += 1
                if iteracja > MAKS_WYWOLAN_NARZEDZI:
                    dziennik.warning("przekroczono limit wywołań narzędzi w turze", extra={"conversation": conversation_id})
                    break
                wyniki_narzedzi: list[dict[str, Any]] = []
                for w in wywolania:
                    narzedzia_uzyte.append(str(w.get("name")))
                    try:
                        rezultat = await self.narzedzia.wykonaj(
                            str(w.get("name")), w.get("input") or {},
                            actor=f"device:{device_id}", conversation_id=conversation_id, device_id=device_id,
                        )  # fmt: skip
                        wyniki_narzedzi.append({"toolUseId": w.get("id"), "name": w.get("name"), "ok": True, "result": rezultat})
                    except ApiError as blad:
                        wyniki_narzedzi.append({"toolUseId": w.get("id"), "name": w.get("name"), "ok": False, "error": blad.code})
                biezacy_prompt = json.dumps({"tool_results": wyniki_narzedzi}, ensure_ascii=False)
        except asyncio.CancelledError:
            task = asyncio.current_task()
            if task is None or task not in self._przerwane:
                raise  # zamknięcie usługi, nie decyzja użytkownika
            self._przerwane.discard(task)
            task.uncancel()
            powod = "interrupted"
        except ModelPolicyError:
            kod_bledu, powod = "E_MODEL_UNAVAILABLE", "failed"
            odrzucono = "tools_available"
        except ModelUnavailable:
            kod_bledu, powod = "E_MODEL_UNAVAILABLE", "failed"
        if not kod_bledu and wynik.get("is_error"):
            kod_bledu, powod = "E_MODEL_UNAVAILABLE", "failed"
        if odrzucono and not kod_bledu:
            kod_bledu, powod = "E_EXTERNAL_ORIGIN_BLOCKED", "failed"

        tekst = "".join(fragmenty)
        status = {"complete": "complete", "interrupted": "interrupted"}.get(powod, "failed")
        id_wiadomosci = None
        if tekst or kod_bledu is None:
            wiersz = await self.pula.fetchrow(
                "INSERT INTO messages (conversation_id, role, content, status) VALUES ($1,'assistant',$2,$3)"
                " RETURNING id",
                uuid.UUID(conversation_id), tekst, status,
            )  # fmt: skip
            id_wiadomosci = wiersz["id"]
        if wynik:
            await self.pula.execute(
                "INSERT INTO model_usage (conversation_id, message_id, model_label, input_tokens, output_tokens,"
                " cache_read_tokens, cache_write_tokens, cost_usd) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
                uuid.UUID(conversation_id), id_wiadomosci, self.konfiguracja.model_label,
                wynik.get("input_tokens", 0), wynik.get("output_tokens", 0), wynik.get("cache_read_tokens", 0),
                wynik.get("cache_write_tokens", 0), wynik.get("cost_usd", 0.0),
            )  # fmt: skip
            if wynik.get("session_id"):
                await self.pula.execute(
                    "UPDATE conversations SET model_session_id = $2, updated_at = now() WHERE id = $1",
                    uuid.UUID(conversation_id), str(wynik["session_id"]),
                )  # fmt: skip
        # audyt wywołania modelu: lista narzędzi z inicjalizacji (dowód: tools == []), bez treści
        await self.audyt.record(
            f"device:{device_id}", "model.call", "change",
            "interrupted" if powod == "interrupted" else ("ok" if kod_bledu is None else f"error:{kod_bledu}"),
            params={
                "place": self.konfiguracja.model_place, "label": self.konfiguracja.model_label,
                "tools": narzedzia_audyt, "tool_calls": narzedzia_uzyte, "chunks": indeks, "rejected": odrzucono,
            },
            conversation_id=conversation_id,
        )  # fmt: skip
        if kod_bledu:
            self._blad(conversation_id, client_id, kod_bledu)
        if powod == "complete" and tekst and self.po_turze is not None:
            try:
                await self.po_turze(conversation_id, prompt, tekst)
            except Exception:  # noqa: BLE001 - zapis do pamięci nie może zepsuć odpowiedzi
                dziennik.warning("zapis tury do pamięci nie powiódł się", extra={"conversation": conversation_id})
        self.hub.publish(
            "chat.end", conversation_id, {"conversationId": conversation_id, "reason": powod, "chunks": indeks},
            correlation_id=client_id,
        )  # fmt: skip

