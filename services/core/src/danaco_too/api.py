# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Trasy HTTP rdzenia `/api/...` (nazwy po polsku, ładunki wg contracts/schemas/contract.json).

Każda trasa (poza /api/health i rejestracją) wymaga podpisu urządzenia (decyzja „Uwierzytelnienie urządzeń”), przechodzi kontrolę zasad
(policy) i zostawia wpis w dzienniku audytowym (kto, co, kiedy, skutek — bez treści).
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from danaco_too_contract import CONTRACT_VERSION, ContractValidationError, Envelope
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import auth, policy
from . import decisions as modul_decyzji
from .agents import PARAMETRY_ZESPOLU, AgentAdapter
from .body_limit import LIMIT_CIALA_B, komunikat_limitu
from .conversation import opis_rozmowy, opis_wiadomosci
from .db import iso
from .devices import opis_urzadzenia
from .errors import ApiError
from .memory import opis_wpisu
from .models import Device
from .orders import wczytaj_zlecenia
from .queue import opis_zadania
from .schemas import (
    AgentMessageIn,
    AgentStartIn,
    AutonomyUpdateIn,
    ChatUserMessageIn,
    ConversationCreateIn,
    DeviceRegistrationIn,
    JobCreateIn,
    KeyRotationIn,
    MemoryUpdateIn,
    MemoryWriteIn,
    SendMessageIn,
    parsuj,
)
from .services import Services

dziennik = logging.getLogger("danaco_too.api")

LIMIT_AGENTOW_NA_SESJE = 8


@dataclass
class Wynik:
    dane: Any  # słownik albo funkcja (id wpisu audytu) → słownik
    status: int = 200
    params: Any = None
    conversation_id: str | None = None
    undo: bool = False
    akcja_audytu: str | None = None


def uslugi(request: Any) -> Services:
    uslugi_ = getattr(request.app.state, "services", None)
    if uslugi_ is None:
        raise ApiError("E_DATABASE_UNAVAILABLE")
    return uslugi_


async def cialo_json(request: Request) -> Any:
    """Ciało żądania jako JSON; czytane strumieniowo z licznikiem (limit pilnuje też middleware `limit_ciala`)."""
    if hasattr(request, "_body"):  # już przeczytane (np. przez uwierzytelnienie), a limit sprawdziło middleware
        surowe = request._body
        if len(surowe) > LIMIT_CIALA_B:
            raise ApiError("E_BAD_REQUEST", komunikat_limitu(LIMIT_CIALA_B))
    else:
        kawalki: list[bytes] = []
        odczytano = 0
        async for kawalek in request.stream():
            odczytano += len(kawalek)
            if odczytano > LIMIT_CIALA_B:
                raise ApiError("E_BAD_REQUEST", komunikat_limitu(LIMIT_CIALA_B))
            kawalki.append(kawalek)
        surowe = b"".join(kawalki)
        request._body = surowe  # jak Request.body(): kolejne odczyty (podpis żądania) dostają to samo ciało
    try:
        return json.loads(surowe or b"{}")
    except ValueError as blad:
        raise ApiError("E_BAD_REQUEST", "Ciało żądania nie jest poprawnym JSON.") from blad


def _int_z_zapytania(request: Request, nazwa: str, domyslnie: int) -> int:
    surowa = request.query_params.get(nazwa)
    if surowa is None:
        return domyslnie
    try:
        return int(surowa)
    except ValueError as blad:
        raise ApiError("E_BAD_REQUEST", f"Parametr {nazwa} musi być liczbą całkowitą.") from blad


Obsluga = Callable[[Request, Services, Device], Awaitable[Wynik]]


def trasa(akcja: str) -> Callable[[Obsluga], Callable[[Request], Awaitable[Response]]]:
    """Dekorator: uwierzytelnienie podpisem, kontrola zasad, audyt (także odmów i błędów)."""

    def dekorator(funkcja: Obsluga) -> Callable[[Request], Awaitable[Response]]:
        async def endpoint(request: Request) -> Response:
            s = uslugi(request)
            try:
                urzadzenie = await s.devices.authenticate(request)
            except ApiError as blad:
                await _audyt_bledu_uwierzytelnienia(s, blad)
                raise
            actor = f"device:{urzadzenie.id}"
            try:
                poziom = policy.autoryzuj(urzadzenie, akcja)
            except ApiError as blad:
                await s.audit.record(actor, akcja, "read", f"denied:{blad.code}")
                raise
            try:
                if poziom == "critical":
                    await _wymagaj_potwierdzenia_krytycznego(request, s, urzadzenie, akcja)
                wynik = await funkcja(request, s, urzadzenie)
            except ApiError as blad:
                await s.audit.record(actor, akcja, poziom, f"error:{blad.code}", params=blad.details or None)
                raise
            akcja_audytu = wynik.akcja_audytu or akcja
            id_audytu, _ = await s.audit.record(
                actor, akcja_audytu, policy.poziom_dzialania(akcja_audytu), "ok", params=wynik.params,
                conversation_id=wynik.conversation_id, with_undo=wynik.undo,
            )  # fmt: skip
            dane = wynik.dane(id_audytu) if callable(wynik.dane) else wynik.dane
            return JSONResponse(dane, status_code=wynik.status)

        endpoint.__name__ = f"trasa_{akcja.replace('.', '_')}"
        return endpoint

    return dekorator


async def _wymagaj_potwierdzenia_krytycznego(request: Request, s: Services, device: Device, akcja: str) -> None:
    """Działanie krytyczne: pole `confirmation` w ciele JSON podpisane kluczem urządzenia (policy.wymagaj_potwierdzenia)."""
    cialo = await cialo_json(request)
    if not isinstance(cialo, dict):
        raise ApiError("E_BAD_REQUEST", "Ciało żądania musi być obiektem JSON.")
    policy.wymagaj_potwierdzenia(device, akcja, cialo, s.config.credential_confirmation_window_s)


async def _audyt_bledu_uwierzytelnienia(s: Services, blad: ApiError) -> None:
    """Nieudane uwierzytelnienie: wpis `auth.failed` ograniczony do jednego na sekundę (bez adresu i nagłówków).

    Pominięte w tym czasie błędy trafiają do licznika zbiorczego (`suppressed`) następnego wpisu.
    """
    teraz = time.monotonic()
    if teraz - s.ostatni_blad_uwierzytelnienia >= 1.0:
        s.ostatni_blad_uwierzytelnienia = teraz
        pominiete, s.devices.pominiete_bledy_uwierzytelnienia = s.devices.pominiete_bledy_uwierzytelnienia, 0
        await s.audit.record("anonymous", "auth.failed", "read", blad.code, plane="system",
                             params={"suppressed": pominiete} if pominiete else None)  # fmt: skip
    else:
        s.devices.pominiete_bledy_uwierzytelnienia += 1


async def _audyt_bledu_rejestracji(s: Services, blad: ApiError, typ_urzadzenia: str) -> None:
    """Nieudana rejestracja: wpis `device.register error:*` ograniczony do jednego na sekundę (jak `auth.failed`)."""
    urzadzenia = s.devices
    teraz = time.monotonic()
    if teraz - urzadzenia.ostatni_blad_rejestracji >= 1.0:
        urzadzenia.ostatni_blad_rejestracji = teraz
        pominiete, urzadzenia.pominiete_bledy_rejestracji = urzadzenia.pominiete_bledy_rejestracji, 0
        params: dict[str, Any] = {"deviceType": typ_urzadzenia}
        if pominiete:
            params["suppressed"] = pominiete
        await s.audit.record("anonymous", "device.register", "change", f"error:{blad.code}", plane="system", params=params)
    else:
        urzadzenia.pominiete_bledy_rejestracji += 1


# --- zdrowie jest w aplikacji; poniżej trasy z uwierzytelnieniem -------------------------------------------------


async def rejestracja_urzadzenia(request: Request) -> Response:
    """POST /api/devices/registration — kod jednorazowy + dowód posiadania klucza (podpis żądania)."""
    s = uslugi(request)
    dane = parsuj(DeviceRegistrationIn, await cialo_json(request))
    auth.dekoduj_klucz_publiczny(dane.publicKey)  # zły format klucza = E_BAD_REQUEST, zanim sprawdzimy podpis
    try:
        # limit nieudanych kodów sprawdzany PRZED weryfikacją podpisu i zużyciem nonce: zablokowany klient nie zapisuje w bazie
        if s.devices.limiter_kodow.zablokowany():
            raise ApiError("E_RATE_LIMITED")
        await s.devices.authenticate_registration(request, dane.publicKey)
        urzadzenie = await s.devices.register(
            dane.pairingCode, dane.deviceName, dane.deviceType, dane.publicKey, dane.attestation
        )  # fmt: skip
    except ApiError as blad:
        await _audyt_bledu_rejestracji(s, blad, dane.deviceType)
        raise
    odpowiedz = {"deviceId": str(urzadzenie["id"]), "level": urzadzenie["level"], "contractVersion": CONTRACT_VERSION}
    await s.audit.record(
        f"device:{urzadzenie['id']}", "device.register", "change", "ok",
        params={"deviceType": dane.deviceType, "attestationChain": len(dane.attestation or [])},
    )  # fmt: skip
    s.hub.publish("device.registered", "system", odpowiedz)
    return JSONResponse(odpowiedz, status_code=201)


@trasa("device.pair_start")
async def parowanie(request: Request, s: Services, device: Device) -> Wynik:
    kod, wygasa = await s.devices.create_pairing_code(f"device:{device.id}")
    return Wynik({"code": kod, "expiresAt": iso(wygasa)}, 201)


@trasa("device.list")
async def lista_urzadzen(request: Request, s: Services, device: Device) -> Wynik:
    return Wynik({"items": [opis_urzadzenia(w) for w in await s.devices.list()]})


@trasa("device.key_rotate")
async def odswiez_klucz(request: Request, s: Services, device: Device) -> Wynik:
    dane = parsuj(KeyRotationIn, await cialo_json(request))
    wiersz = await s.devices.rotate_key(device, dane.newPublicKey, dane.proof)
    odpowiedz = {"deviceId": str(wiersz["id"]), "level": wiersz["level"], "contractVersion": CONTRACT_VERSION}
    return Wynik(odpowiedz)


@trasa("device.revoke")
async def odwolaj_urzadzenie(request: Request, s: Services, device: Device) -> Wynik:
    cel = request.path_params["id"]
    wiersz = await s.devices.revoke(cel, f"device:{device.id}")
    return Wynik(opis_urzadzenia(wiersz), params={"deviceId": cel})


@trasa("device.result")
async def wynik_dzialania(request: Request, s: Services, device: Device) -> Wynik:
    # Odesłanie wyniku narzędzia urządzenia przez kanał SSE (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): klienci bez WebSocketu (rozszerzenie)
    # oddają wynik tą trasą. most.rozwiaz przyjmuje wynik tylko od urządzenia, do którego działanie wysłano
    # (device_id z uwierzytelnionego żądania), więc obce urządzenie nie podrobi cudzego actionId.
    if s.most is None:
        raise ApiError("E_INTEGRATION_UNAVAILABLE", "Most działań urządzeń nie jest podłączony.")
    ladunek = await cialo_json(request)
    if not isinstance(ladunek, dict) or not ladunek.get("actionId"):
        raise ApiError("E_BAD_REQUEST", "device.result wymaga payload z actionId.")
    s.most.rozwiaz(ladunek, device_id=device.id)
    return Wynik({})


# --- rozmowy ----------------------------------------------------------------------------------------------------


@trasa("conversation.create")
async def zaloz_rozmowe(request: Request, s: Services, device: Device) -> Wynik:
    dane = parsuj(ConversationCreateIn, await cialo_json(request))
    wiersz = await s.conversations.create(device.id, dane.title)
    return Wynik(opis_rozmowy(wiersz), 201, conversation_id=str(wiersz["id"]))


@trasa("conversation.list")
async def lista_rozmow(request: Request, s: Services, device: Device) -> Wynik:
    wiersze = await s.conversations.list(_int_z_zapytania(request, "limit", 50))
    return Wynik({"items": [opis_rozmowy(w) for w in wiersze]})


@trasa("conversation.history")
async def historia_rozmowy(request: Request, s: Services, device: Device) -> Wynik:
    id_rozmowy = request.path_params["id"]
    wiersze, wiecej = await s.conversations.history(
        id_rozmowy, _int_z_zapytania(request, "after", 0), _int_z_zapytania(request, "limit", 50)
    )
    return Wynik(
        {"conversationId": id_rozmowy, "items": [opis_wiadomosci(w) for w in wiersze], "hasMore": wiecej},
        conversation_id=id_rozmowy,
    )  # fmt: skip


async def przyjmij_wiadomosc(s: Services, device: Device, id_rozmowy: str, tekst: str, id_klienta: str | None) -> Wynik:
    """Wspólna ścieżka dla REST i WebSocket: zapis wiadomości i start tury modelu."""
    wiersz, duplikat = await s.conversations.send(id_rozmowy, device.id, tekst, id_klienta)
    return Wynik(
        {"conversationId": id_rozmowy, "messageId": str(wiersz["id"]), "duplicate": duplikat}, 202,
        params={"duplicate": duplikat, "length": len(tekst)}, conversation_id=id_rozmowy, akcja_audytu="chat.message",
    )  # fmt: skip


@trasa("chat.message")
async def wyslij_wiadomosc(request: Request, s: Services, device: Device) -> Wynik:
    dane = parsuj(SendMessageIn, await cialo_json(request))
    return await przyjmij_wiadomosc(s, device, request.path_params["id"], dane.text, dane.clientId or str(uuid.uuid4()))


@trasa("chat.message")
async def polecenie_koperta(request: Request, s: Services, device: Device) -> Wynik:
    """POST /api/commands — zapas HTTP dla kanału WebSocket: koperta z kontraktu (klucz idempotencji = id)."""
    surowa = await cialo_json(request)
    try:
        koperta = Envelope.from_dict(surowa)
    except (ContractValidationError, ValueError) as blad:
        raise ApiError("E_BAD_REQUEST", "Koperta niezgodna z kontraktem.") from blad
    if koperta.type != "chat.message":
        raise ApiError("E_BAD_REQUEST", "Nieobsługiwany typ polecenia (dostępne: chat.message).")
    ladunek = parsuj(ChatUserMessageIn, koperta.payload)
    return await przyjmij_wiadomosc(s, device, ladunek.conversationId, ladunek.text, koperta.id)


# --- pamięć -----------------------------------------------------------------------------------------------------


@trasa("memory.write")
async def zapisz_pamiec(request: Request, s: Services, device: Device) -> Wynik:
    dane = parsuj(MemoryWriteIn, await cialo_json(request))
    wiersz = await s.memory.write(dane.kind, dane.text, dane.source, dane.confidence, dane.retentionClass)
    return Wynik(opis_wpisu(wiersz), 201, params={"memoryId": str(wiersz["id"]), "kind": dane.kind})


@trasa("memory.update")
async def zmien_pamiec(request: Request, s: Services, device: Device) -> Wynik:
    dane = parsuj(MemoryUpdateIn, await cialo_json(request))
    wiersz = await s.memory.update(request.path_params["id"], dane.text, dane.confidence, dane.kind)
    return Wynik(opis_wpisu(wiersz), params={"memoryId": str(wiersz["id"])})


@trasa("memory.search")
async def szukaj_pamieci(request: Request, s: Services, device: Device) -> Wynik:
    zapytanie = request.query_params.get("q", "")
    prog = request.query_params.get("maxDistance")
    try:
        max_distance = float(prog) if prog is not None else None
    except ValueError as blad:
        raise ApiError("E_BAD_REQUEST", "Parametr maxDistance musi być liczbą.") from blad
    wiersze, tryb = await s.memory.search(zapytanie, _int_z_zapytania(request, "limit", 10), max_distance)
    return Wynik({"items": [opis_wpisu(w) for w in wiersze], "mode": tryb}, params={"hits": len(wiersze), "mode": tryb})


@trasa("memory.delete")
async def usun_pamiec(request: Request, s: Services, device: Device) -> Wynik:
    twarde = request.query_params.get("hard") in {"1", "true"}
    akcja = "memory.delete_hard" if twarde else "memory.delete"
    if twarde:
        policy.autoryzuj(device, akcja)
        # nieodwracalne usunięcie: confirmation w ciele DELETE, podpisane nad kanonicznym ciałem {"id": <id>, "hard": true}
        cialo = await cialo_json(request)
        if not isinstance(cialo, dict):
            raise ApiError("E_BAD_REQUEST", "Ciało żądania musi być obiektem JSON.")
        kanoniczne = {"id": request.path_params["id"], "hard": True, "confirmation": cialo.get("confirmation")}
        policy.wymagaj_potwierdzenia(device, akcja, kanoniczne, s.config.credential_confirmation_window_s)
    wiersz = await s.memory.delete(request.path_params["id"], hard=twarde)
    identyfikator = str(wiersz["id"])

    def dane(id_audytu: int) -> dict[str, Any]:
        wynik: dict[str, Any] = {"id": identyfikator, "hard": twarde}
        if not twarde:
            wynik["undoAuditId"] = id_audytu
        return wynik

    return Wynik(dane, params={"memoryId": identyfikator, "hard": twarde}, undo=not twarde, akcja_audytu=akcja)


# --- kolejka ----------------------------------------------------------------------------------------------------


@trasa("queue.list")
async def lista_kolejki(request: Request, s: Services, device: Device) -> Wynik:
    wiersze = await s.queue.list(request.query_params.get("status"), _int_z_zapytania(request, "limit", 50))
    return Wynik({"items": [opis_zadania(w) for w in wiersze]})


# Rodzaje zadań obsługiwane przez workera (obslugi_domyslne, obslugi_integracji, obslugi_wykonawcze, planista) i ich rodziny:
# klient nie zleca ich przez POST /api/queue. Wyjątek: odświeżenia poczty i kalendarza (bez ładunku, bez skutków ubocznych).
PREFIKSY_ZADAN_SYSTEMOWYCH = ("exec.", "mail.", "calendar.", "sms.", "phone.", "integrations.", "memory.", "retention.",
                              "agents.", "credential.")  # fmt: skip
RODZAJE_ZADAN_DOZWOLONE_Z_API = frozenset({"mail.sync", "calendar.sync"})


def rodzaj_zastrzezony(rodzaj: str) -> bool:
    nazwa = rodzaj.strip().lower()
    return nazwa.startswith(PREFIKSY_ZADAN_SYSTEMOWYCH) and nazwa not in RODZAJE_ZADAN_DOZWOLONE_Z_API


@trasa("queue.enqueue")
async def dodaj_zadanie(request: Request, s: Services, device: Device) -> Wynik:
    dane = parsuj(JobCreateIn, await cialo_json(request))
    if rodzaj_zastrzezony(dane.kind):
        # rodzaje systemowe zakłada tylko rdzeń (integracje, planista); wpis audytu zawiera rodzaj, ale nie ładunek
        raise ApiError("E_FORBIDDEN", "Ten rodzaj zadania nie może być zlecony przez API.", details={"kind": dane.kind[:80]})
    wiersz = await s.queue.enqueue(
        dane.kind, dane.payload, title=dane.title, delay_s=dane.delaySeconds, max_attempts=dane.maxAttempts,
        requires_approval=dane.requiresApproval, created_by=f"device:{device.id}",
    )  # fmt: skip
    opis = opis_zadania(wiersz)
    s.hub.publish("queue.changed", "system", {"jobId": opis["id"], "state": opis["state"]})
    if opis["state"] == "pending_approval":
        s.hub.publish("notify.created", "system", {"kind": "job", "title": dane.title or dane.kind, "refId": str(opis["id"])})
    return Wynik(opis, 201, params={"jobId": opis["id"], "kind": dane.kind, "requiresApproval": dane.requiresApproval})


@trasa("queue.approve")
async def zatwierdz_zadanie(request: Request, s: Services, device: Device) -> Wynik:
    numer = _numer(request)
    opis = opis_zadania(await s.queue.approve(numer, f"device:{device.id}"))
    s.hub.publish("queue.changed", "system", {"jobId": numer, "state": opis["state"]})
    return Wynik(opis, params={"jobId": numer})


@trasa("queue.reject")
async def odrzuc_zadanie(request: Request, s: Services, device: Device) -> Wynik:
    numer = _numer(request)
    opis = opis_zadania(await s.queue.reject(numer, f"device:{device.id}"))
    s.hub.publish("queue.changed", "system", {"jobId": numer, "state": opis["state"]})
    return Wynik(opis, params={"jobId": numer})


def _numer(request: Request) -> int:
    try:
        return int(request.path_params["id"])
    except ValueError as blad:
        raise ApiError("E_NOT_FOUND") from blad


# --- decyzje i zlecenia -----------------------------------------------------------------------------------------


@trasa("decisions.list")
async def lista_decyzji(request: Request, s: Services, device: Device) -> Wynik:
    stan = request.query_params.get("status")
    if stan is not None and stan not in {"pending", "resolved", "withdrawn"}:
        raise ApiError("E_BAD_REQUEST", "Nieznany stan decyzji.")
    wiersze = await modul_decyzji.lista(s.pool, stan)
    return Wynik({"items": [modul_decyzji.opis_decyzji(w) for w in wiersze]})


@trasa("decisions.refresh")
async def odswiez_decyzje(request: Request, s: Services, device: Device) -> Wynik:
    wynik = await s.synchronizuj_decyzje()
    wiersze = await modul_decyzji.lista(s.pool)
    return Wynik(
        {"items": [modul_decyzji.opis_decyzji(w) for w in wiersze]},
        params={"files": wynik.plikow, "invalid": wynik.nieprawidlowych, "new": wynik.nowych},
    )  # fmt: skip


@trasa("decisions.show")
async def pokaz_w_sesji(request: Request, s: Services, device: Device) -> Wynik:
    identyfikator = request.path_params["id"]
    wiersz = await s.pool.fetchrow("UPDATE decisions SET shown_at = now() WHERE id = $1 RETURNING *", identyfikator)
    if wiersz is None:
        raise ApiError("E_NOT_FOUND")
    dane = {
        "id": wiersz["id"], "account": wiersz["account"], "sessionId": wiersz["session_id"],
        "place": wiersz["place"], "pointNr": wiersz["point_nr"],
        "instruction": modul_decyzji.instrukcja_rozstrzygniecia(wiersz),
    }  # fmt: skip
    return Wynik({k: v for k, v in dane.items() if v is not None}, params={"decisionId": identyfikator})


@trasa("orders.list")
async def lista_zlecen(request: Request, s: Services, device: Device) -> Wynik:
    zlecenia = await asyncio.to_thread(wczytaj_zlecenia, s.config.orders_dir)
    return Wynik({"items": zlecenia}, params={"count": len(zlecenia)})


# --- agenci w tle -----------------------------------------------------------------------------------------------


def _adapter(s: Services) -> AgentAdapter:
    if s.agents is None:
        raise ApiError("E_AGENT_UNAVAILABLE", "Agenci w tle są wyłączeni na tym serwerze (agents_mode=off).")
    return s.agents


def _numer_agenta(request: Request) -> int:
    return int(request.path_params["number"])


@trasa("agents.start")
async def uruchom_agenta(request: Request, s: Services, device: Device) -> Wynik:
    adapter = _adapter(s)
    dane = parsuj(AgentStartIn, await cialo_json(request))
    sesja = dane.sessionId or s.config.agents_session
    if await adapter.active_count(sesja) >= LIMIT_AGENTOW_NA_SESJE:
        raise ApiError("E_CONFLICT", f"Osiągnięto limit {LIMIT_AGENTOW_NA_SESJE} agentów działających jednocześnie w sesji.")
    parametry = {
        "role": dane.role, "effort": dane.effort, "max_turns": dane.maxTurns, "budget_usd": dane.budgetUsd,
        "write_scope": dane.writeScope, "worktree": dane.worktree,
    }  # fmt: skip
    assert set(parametry) == set(PARAMETRY_ZESPOLU)
    info = await adapter.start(sesja, dane.agentType, dane.task, description=dane.description, model=dane.model,
                               params=parametry)  # fmt: skip
    s.hub.publish("notify.created", "system", {"kind": "agent", "title": "Uruchomiono agenta",
                                                "refId": f"{info['sessionId']}:{info['number']}"})  # fmt: skip
    return Wynik(info, 201, params={"agentType": dane.agentType, "role": dane.role, "effort": dane.effort,
                                    "maxTurns": dane.maxTurns, "budgetUsd": dane.budgetUsd,
                                    "number": info["number"]})  # fmt: skip


@trasa("agents.status")
async def stan_agenta(request: Request, s: Services, device: Device) -> Wynik:
    info = await _adapter(s).result(request.path_params["session"], _numer_agenta(request))
    return Wynik(info, params={"session": info["sessionId"], "number": info["number"]})


@trasa("agents.message")
async def wiadomosc_do_agenta(request: Request, s: Services, device: Device) -> Wynik:
    dane = parsuj(AgentMessageIn, await cialo_json(request))
    info = await _adapter(s).message(request.path_params["session"], _numer_agenta(request), dane.text)
    return Wynik(info, params={"session": info["sessionId"], "number": info["number"], "length": len(dane.text)})


@trasa("agents.stop")
async def zatrzymaj_agenta(request: Request, s: Services, device: Device) -> Wynik:
    info = await _adapter(s).stop(request.path_params["session"], _numer_agenta(request))
    return Wynik(info, params={"session": info["sessionId"], "number": info["number"]})


# --- autonomia, audyt, stan -------------------------------------------------------------------------------------


@trasa("autonomy.list")
async def lista_autonomii(request: Request, s: Services, device: Device) -> Wynik:
    wiersze = await s.pool.fetch("SELECT * FROM autonomy_settings ORDER BY category")
    domyslny = next((int(w["level"]) for w in wiersze if w["category"] == "*"), s.config.default_autonomy)
    elementy = [
        {"category": w["category"], "level": min(int(w["level"]), int(w["locked_max_level"])),
         "lockedMaxLevel": int(w["locked_max_level"]), "description": w["description"]}
        for w in wiersze if w["category"] != "*"
    ]  # fmt: skip
    return Wynik({"defaultLevel": domyslny, "items": elementy})


@trasa("autonomy.update")
async def zmien_autonomie(request: Request, s: Services, device: Device) -> Wynik:
    kategoria = request.path_params["category"]
    dane = parsuj(AutonomyUpdateIn, await cialo_json(request))
    ustawienie = await s.pool.fetchrow("SELECT * FROM autonomy_settings WHERE category = $1", kategoria)
    policy.sprawdz_zmiane_autonomii(kategoria, dane.level, ustawienie, device)
    wiersz = await s.pool.fetchrow(
        "UPDATE autonomy_settings SET level = $2, updated_at = now(), updated_by = $3 WHERE category = $1 RETURNING *",
        kategoria, dane.level, f"device:{device.id}",
    )  # fmt: skip
    odpowiedz = {"category": kategoria, "level": int(wiersz["level"]), "lockedMaxLevel": int(wiersz["locked_max_level"]),
                 "description": wiersz["description"]}  # fmt: skip
    return Wynik(odpowiedz, params={"category": kategoria, "level": dane.level})


@trasa("audit.list")
async def lista_audytu(request: Request, s: Services, device: Device) -> Wynik:
    przed = _int_z_zapytania(request, "before", 0) or None
    prefiks = request.query_params.get("action")
    if prefiks is not None and not all(c.isalnum() or c in "._" for c in prefiks):
        raise ApiError("E_BAD_REQUEST", "Parametr akcja zawiera niedozwolone znaki.")
    wpisy = await s.audit.list(_int_z_zapytania(request, "limit", 50), przed, prefiks)
    return Wynik({"items": wpisy})


@trasa("audit.undo")
async def cofnij(request: Request, s: Services, device: Device) -> Wynik:
    """Cofnięcie działania z tokenem cofnięcia: usunięcie wpisu pamięci (miękkie) w ciągu 7 dni."""
    numer = _numer(request)
    wpis = await s.pool.fetchrow(
        "SELECT action, params_redacted, undo_token, ts FROM audit_log WHERE id = $1", numer
    )
    if wpis is None or wpis["undo_token"] is None:
        raise ApiError("E_NOT_FOUND", "Wpis nie istnieje albo nie można go cofnąć.")
    if wpis["action"] != "memory.delete":
        raise ApiError("E_CONFLICT", "Tego działania nie można cofnąć.")
    cofniete = await s.pool.fetchval(
        "SELECT 1 FROM audit_log WHERE action = 'audit.undo' AND params_redacted->>'auditId' = $1", str(numer)
    )
    if cofniete:
        raise ApiError("E_CONFLICT", "To działanie zostało już cofnięte.")
    wiersz = await s.memory.restore(wpis["params_redacted"]["memoryId"])
    return Wynik(opis_wpisu(wiersz), params={"auditId": str(numer), "memoryId": str(wiersz["id"])})


@trasa("system.snapshot")
async def stan_rdzenia(request: Request, s: Services, device: Device) -> Wynik:
    return Wynik(await migawka(s))


async def migawka(s: Services) -> dict[str, Any]:
    """Stan rdzenia (system.snapshot): po E_RESUME_GAP klient pobiera go zamiast ciągłego ogona zdarzeń."""
    liczby = await s.pool.fetchrow(
        "SELECT (SELECT count(*) FROM decisions WHERE state = 'pending') AS decyzje,"
        " (SELECT count(*) FROM jobs WHERE state = 'pending_approval') AS zadania,"
        " (SELECT count(*) FROM conversations) AS rozmowy"
    )
    zlecenia = await asyncio.to_thread(wczytaj_zlecenia, s.config.orders_dir)
    pracujace = sum(1 for z in zlecenia if z.get("state") in {"running", "queued", "pracuje", "uruchamianie"})
    wynik: dict[str, Any] = {
        "lastSeq": s.hub.last_seq, "pendingDecisions": int(liczby["decyzje"]), "pendingJobs": int(liczby["zadania"]),
        "activeAgents": pracujace, "conversations": int(liczby["rozmowy"]),
    }  # fmt: skip
    if s.konta_modelu is not None:
        wynik["modelAccounts"] = await asyncio.to_thread(s.konta_modelu.migawka)
    return wynik


def trasy() -> list[Route]:
    from .api_c5b import (
        trasy_c5b,  # import w funkcji: moduł korzysta z dekoratora `trasa` z tego pliku
    )

    return [
        *trasy_c5b(),
        Route("/api/devices/registration", rejestracja_urzadzenia, methods=["POST"]),
        Route("/api/devices/pairing", parowanie, methods=["POST"]),
        Route("/api/devices/key", odswiez_klucz, methods=["POST"]),
        Route("/api/devices/{id}/revoke", odwolaj_urzadzenie, methods=["POST"]),
        Route("/api/devices/action-result", wynik_dzialania, methods=["POST"]),
        Route("/api/devices", lista_urzadzen, methods=["GET"]),
        Route("/api/conversations", zaloz_rozmowe, methods=["POST"]),
        Route("/api/conversations", lista_rozmow, methods=["GET"]),
        Route("/api/conversations/{id}/messages", wyslij_wiadomosc, methods=["POST"]),
        Route("/api/conversations/{id}/messages", historia_rozmowy, methods=["GET"]),
        Route("/api/commands", polecenie_koperta, methods=["POST"]),
        Route("/api/memory", zapisz_pamiec, methods=["POST"]),
        Route("/api/memory/search", szukaj_pamieci, methods=["GET"]),
        Route("/api/memory/{id}", zmien_pamiec, methods=["PUT"]),
        Route("/api/memory/{id}", usun_pamiec, methods=["DELETE"]),
        Route("/api/queue", lista_kolejki, methods=["GET"]),
        Route("/api/queue", dodaj_zadanie, methods=["POST"]),
        Route("/api/queue/{id}/approve", zatwierdz_zadanie, methods=["POST"]),
        Route("/api/queue/{id}/reject", odrzuc_zadanie, methods=["POST"]),
        Route("/api/decisions", lista_decyzji, methods=["GET"]),
        Route("/api/decisions/refresh", odswiez_decyzje, methods=["POST"]),
        Route("/api/decisions/{id}/show-in-session", pokaz_w_sesji, methods=["POST"]),
        Route("/api/work-orders", lista_zlecen, methods=["GET"]),
        Route("/api/agents", uruchom_agenta, methods=["POST"]),
        Route("/api/agents/{session}/{number:int}", stan_agenta, methods=["GET"]),
        Route("/api/agents/{session}/{number:int}/message", wiadomosc_do_agenta, methods=["POST"]),
        Route("/api/agents/{session}/{number:int}/stop", zatrzymaj_agenta, methods=["POST"]),
        Route("/api/autonomy", lista_autonomii, methods=["GET"]),
        Route("/api/autonomy/{category}", zmien_autonomie, methods=["PUT"]),
        Route("/api/audit", lista_audytu, methods=["GET"]),
        Route("/api/audit/{id:int}/undo", cofnij, methods=["POST"]),
        Route("/api/status", stan_rdzenia, methods=["GET"]),
    ]
