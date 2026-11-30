# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Kalendarz: lustro wydarzeń CalDAV w bazie i propozycja terminu."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import asyncpg

from ..db import iso
from ..errors import ApiError
from .caldav import CalDavClient, CalDavError, CalendarEvent, tekst_propozycji, wolne_terminy
from .settings import IntegrationsConfig


def opis_wydarzenia(w: asyncpg.Record | CalendarEvent) -> dict[str, Any]:
    if isinstance(w, CalendarEvent):
        return {"uid": w.uid, "start": iso(w.start), "end": iso(w.end), "summary": w.summary, "allDay": w.all_day}
    return {"uid": w["uid"], "start": iso(w["starts_at"]), "end": iso(w["ends_at"]), "summary": w["summary"], "allDay": w["all_day"]}


class CalendarService:
    def __init__(self, pula: asyncpg.Pool, ustawienia: IntegrationsConfig, klient: CalDavClient | None, strefa: str = "Europe/Warsaw") -> None:
        self.pula = pula
        self.ustawienia = ustawienia
        self.klient = klient
        self.strefa = strefa

    async def sync(self, dni: int = 14) -> int:
        if self.klient is None:
            raise ApiError("E_INTEGRATION_UNAVAILABLE", "Kalendarz CalDAV nie jest skonfigurowany.")
        teraz = datetime.now(UTC)
        try:
            wydarzenia = await self.klient.events(teraz - timedelta(days=1), teraz + timedelta(days=dni))
        except CalDavError as blad:
            raise ApiError("E_INTEGRATION_UNAVAILABLE", "Kalendarz CalDAV jest niedostępny.") from blad
        async with self.pula.acquire() as polaczenie, polaczenie.transaction():
            await polaczenie.execute("DELETE FROM calendar_events WHERE ends_at >= $1", teraz - timedelta(days=1))
            for w in wydarzenia:
                await polaczenie.execute(
                    "INSERT INTO calendar_events (uid, starts_at, ends_at, all_day, summary) VALUES ($1,$2,$3,$4,$5)"
                    " ON CONFLICT (calendar, uid, starts_at) DO UPDATE SET ends_at = EXCLUDED.ends_at, summary = EXCLUDED.summary,"
                    " all_day = EXCLUDED.all_day, synced_at = now()",
                    w.uid, w.start, w.end, w.all_day, w.summary[:300],
                )  # fmt: skip
        return len(wydarzenia)

    async def list(self, od: datetime | None = None, do: datetime | None = None, limit: int = 100) -> list[dict[str, Any]]:
        od = od or datetime.now(UTC) - timedelta(hours=1)
        do = do or od + timedelta(days=7)
        wiersze = await self.pula.fetch(
            "SELECT * FROM calendar_events WHERE ends_at > $1 AND starts_at < $2 ORDER BY starts_at LIMIT $3", od, do, max(1, min(limit, 500))
        )
        return [opis_wydarzenia(w) for w in wiersze]

    async def propose(self, temat: str, minuty: int, od: datetime | None = None, do: datetime | None = None, ile: int = 3) -> dict[str, Any]:
        """Wolne okna w godzinach pracy; wydarzenia z CalDAV (na żywo) albo z lustra, gdy klient nie jest skonfigurowany."""
        if not 5 <= minuty <= 480:
            raise ApiError("E_BAD_REQUEST", "Czas trwania musi mieścić się w zakresie 5–480 minut.")
        od = od or datetime.now(UTC)
        do = do or od + timedelta(days=7)
        if do <= od or do - od > timedelta(days=60):
            raise ApiError("E_BAD_REQUEST", "Okno wyszukiwania musi mieć od 1 minuty do 60 dni.")
        if self.klient is not None:
            try:
                zajete = await self.klient.events(od - timedelta(days=1), do)
            except CalDavError as blad:
                raise ApiError("E_INTEGRATION_UNAVAILABLE", "Kalendarz CalDAV jest niedostępny.") from blad
        else:
            wiersze = await self.pula.fetch("SELECT * FROM calendar_events WHERE ends_at > $1 AND starts_at < $2", od, do)
            zajete = [CalendarEvent(w["uid"], w["starts_at"], w["ends_at"], w["summary"], w["all_day"]) for w in wiersze]
        terminy = wolne_terminy(
            zajete, od, do, timedelta(minutes=minuty), godziny=self.ustawienia.working_hours, strefa=self.strefa, ile=max(1, min(ile, 10))
        )  # fmt: skip
        return {
            "subject": temat,
            "slots": [{"start": iso(a), "end": iso(b)} for a, b in terminy],
            "text": tekst_propozycji(temat, terminy, self.strefa),
        }
