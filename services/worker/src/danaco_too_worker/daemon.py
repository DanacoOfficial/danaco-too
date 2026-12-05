# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/worker/src/danaco_too_worker/daemon.py
# Responsibility:   Implements daemon.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Demon workera: obsługa kolejki (SKIP LOCKED) + planista; łagodne zatrzymanie sygnałem SIGTERM/SIGINT, awaria = wyjście z błędem."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import signal

import asyncpg
from danaco_too.audit import AuditLog
from danaco_too.config import DEFAULTS, Config
from danaco_too.executor import Executor, executor_handlers
from danaco_too.integrations.handlers import integration_handlers
from danaco_too.integrations.wiring import Integrations, build_integrations
from danaco_too.queue import JobQueue
from danaco_too.worker import Worker, default_handlers

from . import scheduler

log = logging.getLogger("danaco_too_worker")


def build_daemon(pool: asyncpg.Pool, configuration: Config, integrations: Integrations | None = None) -> tuple[Worker, Integrations]:
    queue = JobQueue.from_config(pool, configuration or DEFAULTS)
    integrations = integrations or build_integrations(pool, queue, AuditLog(pool), configuration)
    handlers = {**default_handlers(pool, configuration), **integration_handlers(integrations, pool, configuration)}
    if integrations.broker is not None:  # Zadania działają na serwerach i komputerze z dostępami z magazynu poświadczeń „Dostępy”.
        handlers.update(executor_handlers(Executor(integrations.broker, configuration)))
    return Worker(pool, handlers, queue=queue), integrations


class DaemonFailure(RuntimeError):
    """Zadanie robocze (worker albo planista) zakończyło się przed sygnałem zatrzymania — proces ma wyjść z kodem ≠ 0."""


async def _stop_gracefully(worker: Worker, worker_task: asyncio.Task[None], other: list[asyncio.Task[None]],
                              stop_time_s: float) -> None:  # fmt: skip
    """Planista jest przerywany od razu; worker kończy bieżące zadanie (do `stop_time_s`), potem jest anulowany."""
    for task in other:
        task.cancel()
    worker.stop()
    if not worker_task.done():
        await asyncio.wait({worker_task}, timeout=stop_time_s)
        if not worker_task.done():
            log.warning("zadanie nie skończyło się w czasie zatrzymania — przerywam", extra={"timeout_s": stop_time_s})
            worker_task.cancel()  # `run_once` zwolni zadanie przez fail(retry) i przepuści anulowanie.
    for task in [worker_task, *other]:
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task


async def run(pool: asyncpg.Pool, configuration: Config, stop: asyncio.Event, *, poll_s: float | None = None,
                  integrations: Integrations | None = None, stop_time_s: float | None = None) -> None:  # fmt: skip
    """Działa do ustawienia zdarzenia `stop` albo do awarii zadania roboczego.

    Zatrzymanie (sygnał): worker nie pobiera nowych zadań i czeka na bieżące najwyżej `stop_time_s` (domyślnie
    30 s; jednostka systemd potrzebuje TimeoutStopSec większego, ≥ 40 s). Zadanie niedokończone w tym czasie jest
    przerywane i zwalniane do ponowienia (`fail`, retry), nie zostaje w `running`.
    Awaria: jeśli worker albo planista zakończy się sam (na przykład wyjątek po utracie bazy), demon zatrzymuje drugie
    zadanie i zgłasza `DaemonFailure`, żeby proces wyszedł z kodem ≠ 0 i systemd (Restart=on-failure) go wznowił.
    """
    settings = configuration or DEFAULTS  # Testy przekazują None razem z gotowymi integracjami.
    poll_s = settings.worker_poll_s if poll_s is None else poll_s
    stop_time_s = settings.worker_stop_time_s if stop_time_s is None else stop_time_s
    worker, integrations = build_daemon(pool, configuration, integrations)
    worker_task = asyncio.create_task(worker.run_forever(pool, poll_s), name="worker")
    scheduler_task = asyncio.create_task(scheduler.loop(worker.queue, integrations.settings), name="scheduler")
    waiting = asyncio.create_task(stop.wait(), name="stop")
    working = {worker_task, scheduler_task}
    failures: list[str] = []
    try:
        ready, _ = await asyncio.wait({*working, waiting}, return_when=asyncio.FIRST_COMPLETED)
        for task in ready & working:
            error = None if task.cancelled() else task.exception()
            reason = type(error).__name__ if error is not None else ("CancelledError" if task.cancelled() else "finished")
            log.error("zadanie demona zakończyło się przed zatrzymaniem", extra={"task": task.get_name(), "error": reason})
            failures.append(f"{task.get_name()}: {reason}")
    finally:
        waiting.cancel()
        await _stop_gracefully(worker, worker_task, [scheduler_task], stop_time_s)
    if failures:
        raise DaemonFailure("; ".join(failures))


def attach_signals(stop: asyncio.Event) -> None:
    loop = asyncio.get_running_loop()
    for signum in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(signum, stop.set)

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
