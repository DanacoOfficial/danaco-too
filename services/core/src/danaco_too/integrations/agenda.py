# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/agenda.py
# Responsibility:   Implements agenda.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Kalendarz: lustro wydarzeń CalDAV w bazie i propozycja terminu."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import asyncpg

from ..constants import LONG_PAGE_SIZE
from ..db import iso
from ..errors import ApiError
from .caldav import CalDavClient, CalDavError, CalendarEvent, free_slots, proposal_text
from .settings import IntegrationsConfig


def event_description(w: asyncpg.Record | CalendarEvent) -> dict[str, Any]:
    if isinstance(w, CalendarEvent):
        return {"uid": w.uid, "start": iso(w.start), "end": iso(w.end), "summary": w.summary, "allDay": w.all_day}
    return {"uid": w["uid"], "start": iso(w["starts_at"]), "end": iso(w["ends_at"]), "summary": w["summary"], "allDay": w["all_day"]}


class CalendarService:
    def __init__(self, pool: asyncpg.Pool, settings: IntegrationsConfig, client: CalDavClient | None, zone: str = "Europe/Warsaw") -> None:
        self.pool = pool
        self.settings = settings
        self.client = client
        self.zone = zone

    async def sync(self, days: int = 14) -> int:
        if self.client is None:
            raise ApiError("E_INTEGRATION_UNAVAILABLE", "Kalendarz CalDAV nie jest skonfigurowany.")
        now = datetime.now(UTC)
        try:
            events = await self.client.events(now - timedelta(days=1), now + timedelta(days=days))
        except CalDavError as error:
            raise ApiError("E_INTEGRATION_UNAVAILABLE", "Kalendarz CalDAV jest niedostępny.") from error
        async with self.pool.acquire() as connection, connection.transaction():
            await connection.execute("DELETE FROM calendar_events WHERE ends_at >= $1", now - timedelta(days=1))
            for w in events:
                await connection.execute(
                    "INSERT INTO calendar_events (uid, starts_at, ends_at, all_day, summary) VALUES ($1,$2,$3,$4,$5)"
                    " ON CONFLICT (calendar, uid, starts_at) DO UPDATE SET ends_at = EXCLUDED.ends_at, summary = EXCLUDED.summary,"
                    " all_day = EXCLUDED.all_day, synced_at = now()",
                    w.uid, w.start, w.end, w.all_day, w.summary[:300],
                )  # fmt: skip
        return len(events)

    async def list(self, od: datetime | None = None, do: datetime | None = None, limit: int = LONG_PAGE_SIZE) -> list[dict[str, Any]]:
        od = od or datetime.now(UTC) - timedelta(hours=1)
        do = do or od + timedelta(days=7)
        lines = await self.pool.fetch(
            "SELECT * FROM calendar_events WHERE ends_at > $1 AND starts_at < $2 ORDER BY starts_at LIMIT $3", od, do, max(1, min(limit, 500))
        )
        return [event_description(w) for w in lines]

    async def propose(self, subject: str, minutes: int, od: datetime | None = None, do: datetime | None = None, count: int = 3) -> dict[str, Any]:
        """Wolne okna w godzinach pracy; wydarzenia z CalDAV (na żywo) albo z lustra, gdy klient nie jest skonfigurowany."""
        if not 5 <= minutes <= 480:
            raise ApiError("E_BAD_REQUEST", "Czas trwania musi mieścić się w zakresie 5–480 minut.")
        od = od or datetime.now(UTC)
        do = do or od + timedelta(days=7)
        if do <= od or do - od > timedelta(days=60):
            raise ApiError("E_BAD_REQUEST", "Okno wyszukiwania musi mieć od 1 minuty do 60 dni.")
        if self.client is not None:
            try:
                busy = await self.client.events(od - timedelta(days=1), do)
            except CalDavError as error:
                raise ApiError("E_INTEGRATION_UNAVAILABLE", "Kalendarz CalDAV jest niedostępny.") from error
        else:
            lines = await self.pool.fetch("SELECT * FROM calendar_events WHERE ends_at > $1 AND starts_at < $2", od, do)
            busy = [CalendarEvent(w["uid"], w["starts_at"], w["ends_at"], w["summary"], w["all_day"]) for w in lines]
        deadlines = free_slots(
            busy, od, do, timedelta(minutes=minutes), hours=self.settings.working_hours, zone=self.zone, count=max(1, min(count, 10))
        )  # fmt: skip
        return {
            "subject": subject,
            "slots": [{"start": iso(a), "end": iso(b)} for a, b in deadlines],
            "text": proposal_text(subject, deadlines, self.zone),
        }

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
