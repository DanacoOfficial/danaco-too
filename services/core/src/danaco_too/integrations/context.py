# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/context.py
# Responsibility:   Implements context.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Moduł kontekstu: co dzieje się teraz — kalendarz, nieprzeczytane, otwarte decyzje i zatwierdzenia (bez wywołań zewnętrznych)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import asyncpg

from .agenda import event_description


class ContextService:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self.pool = pool

    async def snapshot(self) -> dict[str, Any]:
        now = datetime.now(UTC)
        ongoing = await self.pool.fetch(
            "SELECT * FROM calendar_events WHERE starts_at <= $1 AND ends_at > $1 ORDER BY starts_at LIMIT 10", now
        )
        subsequent = await self.pool.fetch(
            "SELECT * FROM calendar_events WHERE starts_at > $1 AND starts_at < $2 ORDER BY starts_at LIMIT 5", now, now + timedelta(hours=24)
        )
        mail = await self.pool.fetch(
            "SELECT label, count(*) AS n FROM mail_messages WHERE NOT is_read AND label <> 'noise' GROUP BY label"
        )
        phone = await self.pool.fetchval("SELECT count(*) FROM phone_events WHERE NOT seen AND label <> 'noise'")
        decisions = await self.pool.fetchval("SELECT count(*) FROM decisions WHERE state = 'pending'")
        approvals = await self.pool.fetchval("SELECT count(*) FROM jobs WHERE state = 'pending_approval'")
        urgent = await self.pool.fetch(
            "SELECT id, account, from_name, from_addr, received_at FROM mail_messages WHERE NOT is_read AND label = 'urgent'"
            " ORDER BY received_at DESC LIMIT 5"
        )
        unread = {w["label"]: int(w["n"]) for w in mail}
        return {
            "generatedAt": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "calendar": {"now": [event_description(w) for w in ongoing], "next24h": [event_description(w) for w in subsequent]},
            "unread": {
                "mail": sum(unread.values()), "mailByLabel": unread, "phone": int(phone or 0),
                "urgentMail": [{"id": int(w["id"]), "account": w["account"], "from": w["from_name"] or w["from_addr"]} for w in urgent],
            },
            "openDecisions": int(decisions or 0),
            "pendingApprovals": int(approvals or 0),
        }

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
