"""Demon workera: obsługa kolejki (SKIP LOCKED) + planista; łagodne zatrzymanie sygnałem SIGTERM/SIGINT."""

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

from . import planista

dziennik = logging.getLogger("danaco_too_worker")


def zbuduj_demona(pula: asyncpg.Pool, konfiguracja: Config, integracje: Integrations | None = None) -> tuple[Worker, Integrations]:
    kolejka = JobQueue(pula)
    integracje = integracje or zbuduj_integracje(pula, kolejka, AuditLog(pula), konfiguracja)
    obslugi = {**obslugi_domyslne(pula, konfiguracja), **obslugi_integracji(integracje, pula, konfiguracja)}
    if integracje.broker is not None:  # zadania na serwerach i komputerze z dostępami z sejfu „Dostępy”
        obslugi.update(obslugi_wykonawcze(Wykonawca(integracje.broker, konfiguracja)))
    return Worker(pula, obslugi), integracje


async def uruchom(pula: asyncpg.Pool, konfiguracja: Config, zatrzymaj: asyncio.Event, *, poll_s: float = 5.0,
                  integracje: Integrations | None = None) -> None:  # fmt: skip
    """Działa do ustawienia zdarzenia `zatrzymaj`; zadania w toku kończą się przed wyjściem (bez przerywania w pół kroku)."""
    worker, integracje = zbuduj_demona(pula, konfiguracja, integracje)
    zadania = [
        asyncio.create_task(worker.run_forever(pula, poll_s), name="worker"),
        asyncio.create_task(planista.petla(worker.kolejka, integracje.settings), name="planista"),
    ]
    await zatrzymaj.wait()
    for zadanie in zadania:
        zadanie.cancel()
    for zadanie in zadania:
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await zadanie


def podlacz_sygnaly(zatrzymaj: asyncio.Event) -> None:
    petla = asyncio.get_running_loop()
    for sygnal in (signal.SIGTERM, signal.SIGINT):
        petla.add_signal_handler(sygnal, zatrzymaj.set)
