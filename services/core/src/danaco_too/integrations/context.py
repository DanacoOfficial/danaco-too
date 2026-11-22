# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Moduł kontekstu: co dzieje się teraz — kalendarz, nieprzeczytane, otwarte decyzje i zatwierdzenia (bez wywołań zewnętrznych)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import asyncpg

from .agenda import opis_wydarzenia


class ContextService:
    def __init__(self, pula: asyncpg.Pool) -> None:
        self.pula = pula

    async def snapshot(self) -> dict[str, Any]:
        teraz = datetime.now(UTC)
        trwajace = await self.pula.fetch(
            "SELECT * FROM calendar_events WHERE starts_at <= $1 AND ends_at > $1 ORDER BY starts_at LIMIT 10", teraz
        )
        kolejne = await self.pula.fetch(
            "SELECT * FROM calendar_events WHERE starts_at > $1 AND starts_at < $2 ORDER BY starts_at LIMIT 5", teraz, teraz + timedelta(hours=24)
        )
        poczta = await self.pula.fetch(
            "SELECT label, count(*) AS n FROM mail_messages WHERE NOT is_read AND label <> 'noise' GROUP BY label"
        )
        telefon = await self.pula.fetchval("SELECT count(*) FROM phone_events WHERE NOT seen AND label <> 'noise'")
        decyzje = await self.pula.fetchval("SELECT count(*) FROM decisions WHERE state = 'pending'")
        zatwierdzenia = await self.pula.fetchval("SELECT count(*) FROM jobs WHERE state = 'pending_approval'")
        pilne = await self.pula.fetch(
            "SELECT id, account, from_name, from_addr, received_at FROM mail_messages WHERE NOT is_read AND label = 'urgent'"
            " ORDER BY received_at DESC LIMIT 5"
        )
        nieprzeczytane = {w["label"]: int(w["n"]) for w in poczta}
        return {
            "generatedAt": teraz.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "calendar": {"now": [opis_wydarzenia(w) for w in trwajace], "next24h": [opis_wydarzenia(w) for w in kolejne]},
            "unread": {
                "mail": sum(nieprzeczytane.values()), "mailByLabel": nieprzeczytane, "phone": int(telefon or 0),
                "urgentMail": [{"id": int(w["id"]), "account": w["account"], "from": w["from_name"] or w["from_addr"]} for w in pilne],
            },
            "openDecisions": int(decyzje or 0),
            "pendingApprovals": int(zatwierdzenia or 0),
        }
