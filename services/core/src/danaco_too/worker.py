"""Worker kolejki: python -m danaco_too.worker — pobiera zadania (SKIP LOCKED) i wykonuje zarejestrowane obsługi.

Obsługi to funkcje `async (zadanie) -> None` rejestrowane pod nazwą rodzaju zadania. Wyjątek = ponowienie z narastającym
odstępem (kolejka.fail); po wyczerpaniu prób zadanie trafia do listy odłożonych (`deferred`). Wybudzenie przez
LISTEN/NOTIFY na kanale `too_jobs` z okresowym odpytywaniem jako zapasem.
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


class Worker:
    def __init__(self, pula: asyncpg.Pool, obslugi: dict[str, Obsluga], worker_id: str | None = None) -> None:
        self.kolejka = JobQueue(pula)
        self.obslugi = obslugi
        self.worker_id = worker_id or f"{socket.gethostname()}:{os.getpid()}"

    async def run_once(self) -> bool:
        """Wykonuje jedno gotowe zadanie; zwraca False, gdy kolejka jest pusta."""
        zadanie = await self.kolejka.claim(self.worker_id, list(self.obslugi))
        if zadanie is None:
            return False
        obsluga = self.obslugi[zadanie["kind"]]
        try:
            await obsluga(zadanie)
        except Exception as blad:  # noqa: BLE001 - każdy błąd obsługi = ponowienie lub odłożenie zadania
            dziennik.warning("błąd zadania", extra={"job": zadanie["id"], "kind": zadanie["kind"], "error": type(blad).__name__})
            await self.kolejka.fail(zadanie["id"], type(blad).__name__)
        else:
            await self.kolejka.complete(zadanie["id"])
        return True

    async def run_until_empty(self) -> int:
        liczba = 0
        while await self.run_once():
            liczba += 1
        return liczba

    async def run_forever(self, pula: asyncpg.Pool, poll_s: float = 5.0) -> None:
        obudzenie = asyncio.Event()
        def wybudz(*_: Any) -> None:
            obudzenie.set()

        async with pula.acquire() as nasluch:
            await nasluch.add_listener("too_jobs", wybudz)
            try:
                while True:
                    await self.kolejka.reclaim_stale()
                    while await self.run_once():
                        pass
                    obudzenie.clear()
                    with contextlib.suppress(TimeoutError):
                        await asyncio.wait_for(obudzenie.wait(), timeout=poll_s)
            finally:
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
