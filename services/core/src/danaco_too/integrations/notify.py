# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/notify.py
# Responsibility:   Implements notify.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Powiadomienia z procesów poza API (worker) przez tabelę outbox → zdarzenie `notify.created` w rdzeniu.

Tytuły nie zawierają treści wiadomości osób trzecich (kontrakt `Notification`).
"""

from __future__ import annotations

import logging
from typing import Any

import asyncpg

from ..constants import LONG_PAGE_SIZE
from ..hub import EventHub

log = logging.getLogger("danaco_too.integrations.notify")


async def save_notification(pool: asyncpg.Pool | asyncpg.Connection, kind: str, title: str, ref_id: str | None = None) -> None:
    payload: dict[str, Any] = {"kind": kind, "title": title[:200]}
    if ref_id:
        payload["refId"] = ref_id
    await pool.execute(
        "INSERT INTO outbox (channel, payload, send_at, expires_at) VALUES ('notify', $1, now(), now() + interval '1 hour')",
        payload,
    )


class RelayNotifications:
    """Publikuje oczekujące wpisy outbox (kanał notify) w centrum zdarzeń; wpis przeterminowany jest oznaczany."""

    def __init__(self, pool: asyncpg.Pool, hub: EventHub) -> None:
        self.pool = pool
        self.hub = hub

    async def empty(self, limit: int = LONG_PAGE_SIZE) -> int:
        async with self.pool.acquire() as connection, connection.transaction():
            lines = await connection.fetch(
                "SELECT id, payload, expires_at < now() AS expired FROM outbox WHERE channel = 'notify' AND state = 'pending'"
                " AND send_at <= now() ORDER BY id FOR UPDATE SKIP LOCKED LIMIT $1",
                limit,
            )
            for w in lines:
                if w["expired"]:
                    await connection.execute("UPDATE outbox SET state = 'expired' WHERE id = $1", w["id"])
                    continue
                self.hub.publish("notify.created", "system", w["payload"])
                await connection.execute("UPDATE outbox SET state = 'sent' WHERE id = $1", w["id"])
        return len(lines)

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
