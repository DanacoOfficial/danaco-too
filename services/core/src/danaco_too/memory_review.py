# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/memory_review.py
# Responsibility:   Implements memory_review.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Przegląd pamięci długoterminowej co 90 dni (decyzja „Pamięć: PostgreSQL 18 + pgvector”) — zadanie workera, bez usuwania danych.

Wpis `long_term` bez zmiany od `retention_long_term_review_days` (domyślnie 90) trafia do przeglądu: użytkownik go
potwierdza (`POST /api/memory/{id}/confirm`, odnawia termin), zmienia albo usuwa (zwykłe trasy pamięci). Zadanie
`memory.review` działa w workerze codziennie (samo planuje następne uruchomienie), ale powiadomienie i wpis audytu
`memory.review` powstają co najwyżej raz na okres przeglądu i tylko, gdy są wpisy do przeglądu.

Worker jest osobnym procesem, więc powiadomienie dla klientów idzie przez PostgreSQL (`NOTIFY too_events`); rdzeń
nasłuchuje kanału (`ListenerNotifications`) i publikuje `notify.created` w centrum zdarzeń.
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
from .constants import PAGE_SIZE
from .errors import ApiError
from .hub import EventHub
from .queue import JobQueue

log = logging.getLogger("danaco_too.memory_review")

CHANNEL_EVENTS = "too_events"
TASK_KIND = "memory.review"
CHECK_PERIOD_S = 86400
ALLOWED_NOTIFICATION_FIELDS = ("kind", "title", "refId")


async def entries_for_review(pool: asyncpg.Pool, days: int, limit: int = PAGE_SIZE) -> list[asyncpg.Record]:
    return await pool.fetch(
        "SELECT id, kind, content, source, confidence, created_at, NULL::float8 AS distance FROM memory_items"
        " WHERE kind = 'long_term' AND deleted_at IS NULL AND updated_at < now() - $1::interval"
        " ORDER BY updated_at LIMIT $2",
        timedelta(days=days), max(1, min(limit, 200)),
    )  # fmt: skip


async def count_for_review(pool: asyncpg.Pool, days: int) -> int:
    return int(
        await pool.fetchval(
            "SELECT count(*) FROM memory_items WHERE kind = 'long_term' AND deleted_at IS NULL"
            " AND updated_at < now() - $1::interval",
            timedelta(days=days),
        )
    )


async def confirm_entry(pool: asyncpg.Pool, item_id: str, columns: str) -> asyncpg.Record:
    """Potwierdzenie w przeglądzie: odnawia termin (updated_at) wpisu długoterminowego."""
    try:
        identifier = uuid.UUID(item_id)
    except ValueError as error:
        raise ApiError("E_NOT_FOUND") from error
    line = await pool.fetchrow(
        "UPDATE memory_items SET updated_at = now() WHERE id = $1 AND kind = 'long_term' AND deleted_at IS NULL"
        f" RETURNING {columns}",
        identifier,
    )
    if line is None:
        raise ApiError("E_NOT_FOUND", "Wpis nie istnieje albo nie jest pamięcią długoterminową.")
    return line


async def notify_via_pg(pool: asyncpg.Pool, payload: dict[str, Any]) -> None:
    await pool.execute("SELECT pg_notify($1, $2)", CHANNEL_EVENTS, json.dumps(payload, ensure_ascii=False))


async def overview_memory(pool: asyncpg.Pool, configuration: Config, *, force: bool = False) -> dict[str, Any]:
    """Jedno sprawdzenie: jeśli są wpisy do przeglądu i okres od poprzedniego powiadomienia minął — powiadamia."""
    days = configuration.retention_long_term_review_days
    due_count = await count_for_review(pool, days)
    result: dict[str, Any] = {"due": due_count, "notified": False}
    if due_count == 0:
        return result
    if not force:
        recently_notified = await pool.fetchval(
            "SELECT EXISTS (SELECT 1 FROM audit_log WHERE action = $1 AND ts > now() - $2::interval)",
            TASK_KIND, timedelta(days=days),
        )  # fmt: skip
        if recently_notified:
            return result
    await notify_via_pg(pool, {"kind": "memory", "title": f"Pamięć do przeglądu: {due_count}", "refId": "memory.review"})
    await AuditLog(pool).record("system", "memory.review", "read", "ok", plane="system", params={"due": due_count})
    result["notified"] = True
    return result


async def schedule_review(queue: JobQueue, slot: int = 0, delay_s: int = 0) -> bool:
    """Dodaje zadanie przeglądu, o ile żadne nie czeka ani nie działa. Zwraca True, gdy dodano."""
    exists = await queue.pool.fetchval(
        "SELECT EXISTS (SELECT 1 FROM jobs WHERE kind = $1 AND state IN ('queued', 'running'))", TASK_KIND
    )
    if exists and delay_s == 0:
        return False
    try:
        await queue.enqueue(
            TASK_KIND, {"slot": slot}, title="Przegląd pamięci długoterminowej", delay_s=delay_s,
            dedupe_key=f"{TASK_KIND}.{slot}",
        )  # fmt: skip
    except ApiError as error:
        if error.code == "E_CONFLICT":  # Konflikt klucza oznacza, że zadanie jest już zaplanowane.
            return False
        raise  # Inne błędy (na przykład baza) przechodzą dalej: zadanie przeglądu zostanie ponowione.
    return True


def overview_handler(pool: asyncpg.Pool, configuration: Config):
    """Obsługa zadania dla workera: sprawdza, powiadamia i planuje następne uruchomienie za dobę."""

    async def handler(task: asyncpg.Record) -> None:
        await overview_memory(pool, configuration)
        slot = int((task["payload"] or {}).get("slot", 0))
        await schedule_review(JobQueue(pool), 1 - slot, CHECK_PERIOD_S)

    return handler


class ListenerNotifications:
    """Rdzeń nasłuchuje (LISTEN) na `too_events`, a powiadomienia z innych procesów (worker) zamienia na `notify.created` w centrum zdarzeń."""

    def __init__(self, configuration: Config, hub: EventHub) -> None:
        self.configuration = configuration
        self.hub = hub
        self._task: asyncio.Task[None] | None = None
        self.ready = asyncio.Event()

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._loop(), name="danaco-too-listener")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._task
            self._task = None

    def _receive(self, _connection: Any, _pid: int, _channel: str, content: str) -> None:
        try:
            data = json.loads(content)
        except ValueError:
            return
        if not isinstance(data, dict) or not isinstance(data.get("title"), str) or not isinstance(data.get("kind"), str):
            return
        self.hub.publish("notify.created", "system", {k: data[k] for k in ALLOWED_NOTIFICATION_FIELDS if isinstance(data.get(k), str)})

    async def _loop(self) -> None:
        while True:
            connection = None
            try:
                connection = await asyncpg.connect(**self.configuration.pg_connection())
                await connection.add_listener(CHANNEL_EVENTS, self._receive)
                self.ready.set()
                while not connection.is_closed():
                    await asyncio.sleep(1.0)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - utrata połączenia = ponowna próba
                log.warning("nasłuch powiadomień przerwany, ponawiam")
            finally:
                self.ready.clear()
                if connection is not None:
                    with contextlib.suppress(Exception):
                        await connection.close()
            await asyncio.sleep(5.0)

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
