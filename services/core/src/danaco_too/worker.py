# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Worker kolejki: python -m danaco_too.worker — pobiera zadania (SKIP LOCKED) i wykonuje zarejestrowane obsługi.

Obsługi to funkcje `async (zadanie) -> None` rejestrowane pod nazwą rodzaju zadania. Wyjątek = ponowienie z narastającym
odstępem (kolejka.fail); po wyczerpaniu prób zadanie trafia do listy odłożonych (`deferred`). Wybudzenie przez
LISTEN/NOTIFY na kanale `too_jobs` z okresowym odpytywaniem jako zapasem.

Produkcyjnie działa jeden proces workera (`danaco_too_worker`, z planistą i obsługami integracji). `python -m
danaco_too.worker` rejestruje tylko obsługi domyślne (retencja, przegląd pamięci) i służy do diagnostyki; uruchomiony
równolegle z `danaco_too_worker` ścigałby się o te same rodzaje zadań, więc nie należy ich uruchamiać razem.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import socket
import sys
from collections.abc import Awaitable, Callable
from typing import Any

import asyncpg

from .config import Config, wczytaj_konfiguracje
from .db import init_polaczenia
from .dziennik import skonfiguruj_dziennik
from .memory_review import obsluga_przegladu, zaplanuj_przeglad
from .queue import JobQueue
from .retention import uruchom_retencje

dziennik = logging.getLogger("danaco_too.worker")

Obsluga = Callable[[asyncpg.Record], Awaitable[None]]

HEARTBEAT_S = 60.0  # odświeżanie dzierżawy zadania (locked_at); reclaim_stale odbiera zadania nieodświeżane przez 600 s


class Worker:
    def __init__(self, pula: asyncpg.Pool, obslugi: dict[str, Obsluga], worker_id: str | None = None) -> None:
        self.kolejka = JobQueue(pula)
        self.obslugi = obslugi
        self.worker_id = worker_id or f"{socket.gethostname()}:{os.getpid()}"
        self.heartbeat_s = HEARTBEAT_S
        self._zatrzymany = False
        self._obudzenie = asyncio.Event()

    def zatrzymaj(self) -> None:
        """Łagodne zatrzymanie: bieżące zadanie się kończy, kolejne nie jest pobierane, `run_forever` wychodzi."""
        self._zatrzymany = True
        self._obudzenie.set()

    @property
    def zatrzymany(self) -> bool:
        return self._zatrzymany

    async def _heartbeat(self, job_id: int) -> None:
        """Co `heartbeat_s` odświeża dzierżawę zadania; błąd bazy nie przerywa zadania (najwyżej reclaim_stale)."""
        while True:
            await asyncio.sleep(self.heartbeat_s)
            try:
                if not await self.kolejka.heartbeat(job_id, self.worker_id):
                    dziennik.warning("utrata dzierżawy zadania (heartbeat)", extra={"job": job_id})
            except Exception as blad:  # noqa: BLE001 - heartbeat jest pomocniczy
                dziennik.warning("heartbeat zadania nie powiódł się", extra={"job": job_id, "error": type(blad).__name__})

    async def run_once(self) -> bool:
        """Wykonuje jedno gotowe zadanie; zwraca False, gdy kolejka jest pusta (albo worker jest zatrzymywany)."""
        if self._zatrzymany:
            return False
        zadanie = await self.kolejka.claim(self.worker_id, list(self.obslugi))
        if zadanie is None:
            return False
        obsluga = self.obslugi[zadanie["kind"]]
        id_zadania, proba = zadanie["id"], zadanie["attempts"]
        heartbeat = asyncio.create_task(self._heartbeat(id_zadania), name=f"heartbeat-{id_zadania}")
        try:
            try:
                await obsluga(zadanie)
            except asyncio.CancelledError:
                # zatrzymanie w trakcie zadania: zwolnij je do ponowienia (nie zostawiaj w `running` do reclaim_stale)
                with contextlib.suppress(Exception):
                    await asyncio.shield(
                        self.kolejka.fail(id_zadania, "przerwane", retry=True, worker_id=self.worker_id, attempts=proba)
                    )
                raise
            except Exception as blad:  # noqa: BLE001 - każdy błąd obsługi = ponowienie lub odłożenie zadania
                dziennik.warning("błąd zadania", extra={"job": id_zadania, "kind": zadanie["kind"], "error": type(blad).__name__})
                await asyncio.shield(
                    self.kolejka.fail(id_zadania, type(blad).__name__, worker_id=self.worker_id, attempts=proba)
                )
            else:
                await asyncio.shield(self.kolejka.complete(id_zadania, self.worker_id, proba))
        finally:
            heartbeat.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await heartbeat
        return True

    async def run_until_empty(self) -> int:
        liczba = 0
        while await self.run_once():
            liczba += 1
        return liczba

    async def run_forever(self, pula: asyncpg.Pool, poll_s: float = 5.0) -> None:
        """Pętla robocza do `zatrzymaj()`; błąd bazy (claim, reclaim_stale) kończy ją wyjątkiem — decyduje o tym demon."""
        def wybudz(*_: Any) -> None:
            self._obudzenie.set()

        async with pula.acquire() as nasluch:
            await nasluch.add_listener("too_jobs", wybudz)
            try:
                while not self._zatrzymany:
                    await self.kolejka.reclaim_stale()
                    while await self.run_once():
                        pass
                    if self._zatrzymany:
                        break
                    self._obudzenie.clear()
                    with contextlib.suppress(TimeoutError):
                        await asyncio.wait_for(self._obudzenie.wait(), timeout=poll_s)
            finally:
                with contextlib.suppress(Exception):  # połączenie mogło paść razem z bazą
                    await nasluch.remove_listener("too_jobs", wybudz)


def obslugi_domyslne(pula: asyncpg.Pool, konfiguracja: Config) -> dict[str, Obsluga]:
    async def retencja(zadanie: asyncpg.Record) -> None:
        await uruchom_retencje(pula, konfiguracja)

    return {"retention.run": retencja, "memory.review": obsluga_przegladu(pula, konfiguracja)}


async def _glowna() -> int:
    konfiguracja = wczytaj_konfiguracje()
    skonfiguruj_dziennik(konfiguracja.log_level)
    argumenty: dict[str, Any] = konfiguracja.pg_polaczenie()
    if not argumenty:
        print("worker: baza danych nie jest skonfigurowana (pg_host albo pg_dsn)", file=sys.stderr)
        return 1
    pula = await asyncpg.create_pool(min_size=1, max_size=4, init=init_polaczenia, **argumenty)
    try:
        await zaplanuj_przeglad(JobQueue(pula))  # przegląd pamięci co 90 dni: samoplanujące się zadanie
        await Worker(pula, obslugi_domyslne(pula, konfiguracja)).run_forever(pula)
    finally:
        await pula.close()
    return 0


def main() -> int:
    try:
        return asyncio.run(_glowna())
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
