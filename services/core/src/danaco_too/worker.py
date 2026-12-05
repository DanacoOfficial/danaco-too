# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/worker.py
# Responsibility:   Implements worker.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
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

from .config import DEFAULTS, Config, load_config
from .db import init_connections
from .logs import configure_logging
from .memory_review import overview_handler, schedule_review
from .queue import JobQueue
from .retention import run_retention

log = logging.getLogger("danaco_too.worker")

Handler = Callable[[asyncpg.Record], Awaitable[None]]

HEARTBEAT_S = 60.0  # odświeżanie dzierżawy zadania (locked_at); reclaim_stale odbiera zadania nieodświeżane przez 600 s


class Worker:
    def __init__(
        self, pool: asyncpg.Pool, handlers: dict[str, Handler], worker_id: str | None = None, queue: JobQueue | None = None
    ) -> None:
        self.queue = queue or JobQueue(pool)
        self.handlers = handlers
        self.worker_id = worker_id or f"{socket.gethostname()}:{os.getpid()}"
        self.heartbeat_s = HEARTBEAT_S
        self._stopped = False
        self._wakeup = asyncio.Event()

    def stop(self) -> None:
        """Łagodne zatrzymanie: bieżące zadanie się kończy, kolejne nie jest pobierane, `run_forever` wychodzi."""
        self._stopped = True
        self._wakeup.set()

    @property
    def stopped(self) -> bool:
        return self._stopped

    async def _heartbeat(self, job_id: int) -> None:
        """Co `heartbeat_s` odświeża dzierżawę zadania; błąd bazy nie przerywa zadania (najwyżej reclaim_stale)."""
        while True:
            await asyncio.sleep(self.heartbeat_s)
            try:
                if not await self.queue.heartbeat(job_id, self.worker_id):
                    log.warning("utrata dzierżawy zadania (heartbeat)", extra={"job": job_id})
            except Exception as error:  # noqa: BLE001 - heartbeat jest pomocniczy
                log.warning("heartbeat zadania nie powiódł się", extra={"job": job_id, "error": type(error).__name__})

    async def run_once(self) -> bool:
        """Wykonuje jedno gotowe zadanie; zwraca False, gdy kolejka jest pusta (albo worker jest zatrzymywany)."""
        if self._stopped:
            return False
        task = await self.queue.claim(self.worker_id, list(self.handlers))
        if task is None:
            return False
        handler = self.handlers[task["kind"]]
        task_id, attempt = task["id"], task["attempts"]
        heartbeat = asyncio.create_task(self._heartbeat(task_id), name=f"heartbeat-{task_id}")
        try:
            try:
                await handler(task)
            except asyncio.CancelledError:
                # zatrzymanie w trakcie zadania: zwolnij je do ponowienia (nie zostawiaj w `running` do reclaim_stale)
                with contextlib.suppress(Exception):
                    await asyncio.shield(
                        self.queue.fail(task_id, "interrupted", retry=True, worker_id=self.worker_id, attempts=attempt)
                    )
                raise
            except Exception as error:  # noqa: BLE001 - każdy błąd obsługi = ponowienie lub odłożenie zadania
                log.warning("błąd zadania", extra={"job": task_id, "kind": task["kind"], "error": type(error).__name__})
                await asyncio.shield(
                    self.queue.fail(task_id, type(error).__name__, worker_id=self.worker_id, attempts=attempt)
                )
            else:
                await asyncio.shield(self.queue.complete(task_id, self.worker_id, attempt))
        finally:
            heartbeat.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await heartbeat
        return True

    async def run_until_empty(self) -> int:
        count = 0
        while await self.run_once():
            count += 1
        return count

    async def run_forever(self, pool: asyncpg.Pool, poll_s: float = DEFAULTS.worker_poll_s) -> None:
        """Pętla robocza do `zatrzymaj()`; błąd bazy (claim, reclaim_stale) kończy ją wyjątkiem — decyduje o tym demon."""
        def wake(*_: Any) -> None:
            self._wakeup.set()

        async with pool.acquire() as listener:
            await listener.add_listener("too_jobs", wake)
            try:
                while not self._stopped:
                    await self.queue.reclaim_stale()
                    while await self.run_once():
                        pass
                    if self._stopped:
                        break
                    self._wakeup.clear()
                    with contextlib.suppress(TimeoutError):
                        await asyncio.wait_for(self._wakeup.wait(), timeout=poll_s)
            finally:
                with contextlib.suppress(Exception):  # połączenie mogło paść razem z bazą
                    await listener.remove_listener("too_jobs", wake)


def default_handlers(pool: asyncpg.Pool, configuration: Config) -> dict[str, Handler]:
    async def retention(task: asyncpg.Record) -> None:
        await run_retention(pool, configuration)

    return {"retention.run": retention, "memory.review": overview_handler(pool, configuration)}


async def _main() -> int:
    configuration = load_config()
    configure_logging(configuration.log_level)
    args: dict[str, Any] = configuration.pg_connection()
    if not args:
        print("worker: baza danych nie jest skonfigurowana (pg_host albo pg_dsn)", file=sys.stderr)
        return 1
    pool = await asyncpg.create_pool(min_size=1, max_size=configuration.worker_pool_max, init=init_connections, **args)
    try:
        await schedule_review(JobQueue(pool))  # przegląd pamięci co 90 dni: samoplanujące się zadanie
        await Worker(pool, default_handlers(pool, configuration)).run_forever(pool)
    finally:
        await pool.close()
    return 0


def main() -> int:
    try:
        return asyncio.run(_main())
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    raise SystemExit(main())

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
