# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Powiadomienia z procesów poza API (worker) przez tabelę outbox → zdarzenie `notify.created` w rdzeniu.

Tytuły nie zawierają treści wiadomości osób trzecich (kontrakt `Notification`).
"""

from __future__ import annotations

import logging
from typing import Any

import asyncpg

from ..hub import EventHub

dziennik = logging.getLogger("danaco_too.integrations.notify")


async def zapisz_powiadomienie(pula: asyncpg.Pool | asyncpg.Connection, kind: str, title: str, ref_id: str | None = None) -> None:
    ladunek: dict[str, Any] = {"kind": kind, "title": title[:200]}
    if ref_id:
        ladunek["refId"] = ref_id
    await pula.execute(
        "INSERT INTO outbox (channel, payload, send_at, expires_at) VALUES ('notify', $1, now(), now() + interval '1 hour')",
        ladunek,
    )


class PrzekaznikPowiadomien:
    """Publikuje oczekujące wpisy outbox (kanał notify) w centrum zdarzeń; wpis przeterminowany jest oznaczany."""

    def __init__(self, pula: asyncpg.Pool, hub: EventHub) -> None:
        self.pula = pula
        self.hub = hub

    async def oproznij(self, limit: int = 100) -> int:
        async with self.pula.acquire() as polaczenie, polaczenie.transaction():
            wiersze = await polaczenie.fetch(
                "SELECT id, payload, expires_at < now() AS expired FROM outbox WHERE channel = 'notify' AND state = 'pending'"
                " AND send_at <= now() ORDER BY id FOR UPDATE SKIP LOCKED LIMIT $1",
                limit,
            )
            for w in wiersze:
                if w["expired"]:
                    await polaczenie.execute("UPDATE outbox SET state = 'expired' WHERE id = $1", w["id"])
                    continue
                self.hub.publish("notify.created", "system", w["payload"])
                await polaczenie.execute("UPDATE outbox SET state = 'sent' WHERE id = $1", w["id"])
        return len(wiersze)
