# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Przegląd pamięci długoterminowej co 90 dni (decyzja „Pamięć: PostgreSQL 18 + pgvector”) — zadanie workera, bez usuwania danych.

Wpis `long_term` bez zmiany od `retention_long_term_review_days` (domyślnie 90) trafia do przeglądu: użytkownik go
potwierdza (`POST /api/pamiec/{id}/potwierdz`, odnawia termin), zmienia albo usuwa (zwykłe trasy pamięci). Zadanie
`memory.review` działa w workerze codziennie (samo planuje następne uruchomienie), ale powiadomienie i wpis audytu
`memory.review` powstają co najwyżej raz na okres przeglądu i tylko, gdy są wpisy do przeglądu.

Worker jest osobnym procesem, więc powiadomienie dla klientów idzie przez PostgreSQL (`NOTIFY too_events`); rdzeń
nasłuchuje kanału (`NasluchPowiadomien`) i publikuje `notify.created` w centrum zdarzeń.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import uuid
from datetime import timedelta
from typing import Any

import asyncpg

from .audit import AuditLog
from .config import Config
from .errors import ApiError
from .hub import EventHub
from .queue import JobQueue

dziennik = logging.getLogger("danaco_too.memory_review")

KANAL_ZDARZEN = "too_events"
RODZAJ_ZADANIA = "memory.review"
OKRES_SPRAWDZANIA_S = 86400
DOZWOLONE_POLA_POWIADOMIENIA = ("kind", "title", "refId")


async def wpisy_do_przegladu(pula: asyncpg.Pool, dni: int, limit: int = 50) -> list[asyncpg.Record]:
    return await pula.fetch(
        "SELECT id, kind, content, source, confidence, created_at, NULL::float8 AS distance FROM memory_items"
        " WHERE kind = 'long_term' AND deleted_at IS NULL AND updated_at < now() - $1::interval"
        " ORDER BY updated_at LIMIT $2",
        timedelta(days=dni), max(1, min(limit, 200)),
    )  # fmt: skip


async def licz_do_przegladu(pula: asyncpg.Pool, dni: int) -> int:
    return int(
        await pula.fetchval(
            "SELECT count(*) FROM memory_items WHERE kind = 'long_term' AND deleted_at IS NULL"
            " AND updated_at < now() - $1::interval",
            timedelta(days=dni),
        )
    )


async def potwierdz_wpis(pula: asyncpg.Pool, item_id: str, kolumny: str) -> asyncpg.Record:
    """Potwierdzenie w przeglądzie: odnawia termin (updated_at) wpisu długoterminowego."""
    try:
        identyfikator = uuid.UUID(item_id)
    except ValueError as blad:
        raise ApiError("E_NOT_FOUND") from blad
    wiersz = await pula.fetchrow(
        "UPDATE memory_items SET updated_at = now() WHERE id = $1 AND kind = 'long_term' AND deleted_at IS NULL"
        f" RETURNING {kolumny}",
        identyfikator,
    )
    if wiersz is None:
        raise ApiError("E_NOT_FOUND", "Wpis nie istnieje albo nie jest pamięcią długoterminową.")
    return wiersz


async def powiadom_przez_pg(pula: asyncpg.Pool, payload: dict[str, Any]) -> None:
    await pula.execute("SELECT pg_notify($1, $2)", KANAL_ZDARZEN, json.dumps(payload, ensure_ascii=False))


async def przeglad_pamieci(pula: asyncpg.Pool, konfiguracja: Config, *, wymus: bool = False) -> dict[str, Any]:
    """Jedno sprawdzenie: jeśli są wpisy do przeglądu i okres od poprzedniego powiadomienia minął — powiadamia."""
    dni = konfiguracja.retention_long_term_review_days
    do_przegladu = await licz_do_przegladu(pula, dni)
    wynik: dict[str, Any] = {"due": do_przegladu, "notified": False}
    if do_przegladu == 0:
        return wynik
    if not wymus:
        niedawno = await pula.fetchval(
            "SELECT EXISTS (SELECT 1 FROM audit_log WHERE action = $1 AND ts > now() - $2::interval)",
            RODZAJ_ZADANIA, timedelta(days=dni),
        )  # fmt: skip
        if niedawno:
            return wynik
    await powiadom_przez_pg(pula, {"kind": "memory", "title": f"Pamięć do przeglądu: {do_przegladu}", "refId": "memory.review"})
    await AuditLog(pula).record("system", "memory.review", "read", "ok", plane="system", params={"due": do_przegladu})
    wynik["notified"] = True
    return wynik


async def zaplanuj_przeglad(kolejka: JobQueue, miejsce: int = 0, opoznienie_s: int = 0) -> bool:
    """Dodaje zadanie przeglądu, o ile żadne nie czeka ani nie działa. Zwraca True, gdy dodano."""
    istnieje = await kolejka.pula.fetchval(
        "SELECT EXISTS (SELECT 1 FROM jobs WHERE kind = $1 AND state IN ('queued', 'running'))", RODZAJ_ZADANIA
    )
    if istnieje and opoznienie_s == 0:
        return False
    try:
        await kolejka.enqueue(
            RODZAJ_ZADANIA, {"slot": miejsce}, title="Przegląd pamięci długoterminowej", delay_s=opoznienie_s,
            dedupe_key=f"{RODZAJ_ZADANIA}.{miejsce}",
        )  # fmt: skip
    except ApiError as blad:
        if blad.code == "E_CONFLICT":  # konflikt klucza = zadanie już zaplanowane
            return False
        raise  # inne błędy (np. baza) przechodzą dalej: zadanie przeglądu zostanie ponowione
    return True


def obsluga_przegladu(pula: asyncpg.Pool, konfiguracja: Config):
    """Obsługa zadania dla workera: sprawdza, powiadamia i planuje następne uruchomienie za dobę."""

    async def obsluga(zadanie: asyncpg.Record) -> None:
        await przeglad_pamieci(pula, konfiguracja)
        slot = int((zadanie["payload"] or {}).get("slot", 0))
        await zaplanuj_przeglad(JobQueue(pula), 1 - slot, OKRES_SPRAWDZANIA_S)

    return obsluga


class NasluchPowiadomien:
    """Rdzeń: LISTEN na `too_events`, powiadomienia z innych procesów (worker) → `notify.created` w centrum zdarzeń."""

    def __init__(self, konfiguracja: Config, hub: EventHub) -> None:
        self.konfiguracja = konfiguracja
        self.hub = hub
        self._zadanie: asyncio.Task[None] | None = None
        self.gotowy = asyncio.Event()

    def start(self) -> None:
        if self._zadanie is None:
            self._zadanie = asyncio.create_task(self._petla(), name="danaco-too-nasluch")

    async def zatrzymaj(self) -> None:
        if self._zadanie is not None:
            self._zadanie.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._zadanie
            self._zadanie = None

    def _odbierz(self, _polaczenie: Any, _pid: int, _kanal: str, tresc: str) -> None:
        try:
            dane = json.loads(tresc)
        except ValueError:
            return
        if not isinstance(dane, dict) or not isinstance(dane.get("title"), str) or not isinstance(dane.get("kind"), str):
            return
        self.hub.publish("notify.created", "system", {k: dane[k] for k in DOZWOLONE_POLA_POWIADOMIENIA if isinstance(dane.get(k), str)})

    async def _petla(self) -> None:
        while True:
            polaczenie = None
            try:
                polaczenie = await asyncpg.connect(**self.konfiguracja.pg_polaczenie())
                await polaczenie.add_listener(KANAL_ZDARZEN, self._odbierz)
                self.gotowy.set()
                while not polaczenie.is_closed():
                    await asyncio.sleep(1.0)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - utrata połączenia = ponowna próba
                dziennik.warning("nasłuch powiadomień przerwany, ponawiam")
            finally:
                self.gotowy.clear()
                if polaczenie is not None:
                    with contextlib.suppress(Exception):
                        await polaczenie.close()
            await asyncio.sleep(5.0)
