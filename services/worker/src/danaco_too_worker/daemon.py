# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Demon workera: obsługa kolejki (SKIP LOCKED) + planista; łagodne zatrzymanie sygnałem SIGTERM/SIGINT, awaria = wyjście z błędem."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import signal

import asyncpg
from danaco_too.audit import AuditLog
from danaco_too.config import Config
from danaco_too.executor import Wykonawca, obslugi_wykonawcze
from danaco_too.integrations.handlers import obslugi_integracji
from danaco_too.integrations.wiring import Integrations, zbuduj_integracje
from danaco_too.queue import JobQueue
from danaco_too.worker import Worker, obslugi_domyslne

from . import scheduler

dziennik = logging.getLogger("danaco_too_worker")
CZAS_ZATRZYMANIA_S = 30.0  # tyle czeka bieżące zadanie po sygnale; potem anulowanie


def zbuduj_demona(pula: asyncpg.Pool, konfiguracja: Config, integracje: Integrations | None = None) -> tuple[Worker, Integrations]:
    kolejka = JobQueue(pula)
    integracje = integracje or zbuduj_integracje(pula, kolejka, AuditLog(pula), konfiguracja)
    obslugi = {**obslugi_domyslne(pula, konfiguracja), **obslugi_integracji(integracje, pula, konfiguracja)}
    if integracje.broker is not None:  # zadania na serwerach i komputerze z dostępami z sejfu „Dostępy”
        obslugi.update(obslugi_wykonawcze(Wykonawca(integracje.broker, konfiguracja)))
    return Worker(pula, obslugi), integracje


class AwariaDemona(RuntimeError):
    """Zadanie robocze (worker albo planista) zakończyło się przed sygnałem zatrzymania — proces ma wyjść z kodem ≠ 0."""


async def _zatrzymaj_lagodnie(worker: Worker, zadanie_workera: asyncio.Task[None], inne: list[asyncio.Task[None]],
                              czas_zatrzymania_s: float) -> None:  # fmt: skip
    """Planista jest przerywany od razu; worker kończy bieżące zadanie (do `czas_zatrzymania_s`), potem jest anulowany."""
    for zadanie in inne:
        zadanie.cancel()
    worker.zatrzymaj()
    if not zadanie_workera.done():
        await asyncio.wait({zadanie_workera}, timeout=czas_zatrzymania_s)
        if not zadanie_workera.done():
            dziennik.warning("zadanie nie skończyło się w czasie zatrzymania — przerywam", extra={"timeout_s": czas_zatrzymania_s})
            zadanie_workera.cancel()  # run_once zwolni zadanie przez fail(retry) i przepuści anulowanie
    for zadanie in [zadanie_workera, *inne]:
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await zadanie


async def uruchom(pula: asyncpg.Pool, konfiguracja: Config, zatrzymaj: asyncio.Event, *, poll_s: float = 5.0,
                  integracje: Integrations | None = None, czas_zatrzymania_s: float = CZAS_ZATRZYMANIA_S) -> None:  # fmt: skip
    """Działa do ustawienia zdarzenia `zatrzymaj` albo do awarii zadania roboczego.

    Zatrzymanie (sygnał): worker nie pobiera nowych zadań i czeka na bieżące najwyżej `czas_zatrzymania_s` (domyślnie
    30 s; jednostka systemd potrzebuje TimeoutStopSec większego, ≥ 40 s). Zadanie niedokończone w tym czasie jest
    przerywane i zwalniane do ponowienia (`fail`, retry), nie zostaje w `running`.
    Awaria: jeśli worker albo planista zakończy się sam (np. wyjątek po utracie bazy), demon zatrzymuje drugie
    zadanie i zgłasza `AwariaDemona`, żeby proces wyszedł z kodem ≠ 0 i systemd (Restart=on-failure) go wznowił.
    """
    worker, integracje = zbuduj_demona(pula, konfiguracja, integracje)
    zadanie_workera = asyncio.create_task(worker.run_forever(pula, poll_s), name="worker")
    zadanie_planisty = asyncio.create_task(scheduler.petla(worker.kolejka, integracje.settings), name="planista")
    czekanie = asyncio.create_task(zatrzymaj.wait(), name="zatrzymanie")
    robocze = {zadanie_workera, zadanie_planisty}
    awarie: list[str] = []
    try:
        gotowe, _ = await asyncio.wait({*robocze, czekanie}, return_when=asyncio.FIRST_COMPLETED)
        for zadanie in gotowe & robocze:
            blad = None if zadanie.cancelled() else zadanie.exception()
            powod = type(blad).__name__ if blad is not None else ("CancelledError" if zadanie.cancelled() else "zakonczone")
            dziennik.error("zadanie demona zakończyło się przed zatrzymaniem", extra={"task": zadanie.get_name(), "error": powod})
            awarie.append(f"{zadanie.get_name()}: {powod}")
    finally:
        czekanie.cancel()
        await _zatrzymaj_lagodnie(worker, zadanie_workera, [zadanie_planisty], czas_zatrzymania_s)
    if awarie:
        raise AwariaDemona("; ".join(awarie))


def podlacz_sygnaly(zatrzymaj: asyncio.Event) -> None:
    petla = asyncio.get_running_loop()
    for sygnal in (signal.SIGTERM, signal.SIGINT):
        petla.add_signal_handler(sygnal, zatrzymaj.set)
