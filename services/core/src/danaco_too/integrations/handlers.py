# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Zadania kolejki integracji (worker): mail.sync, mail.send, calendar.sync, integrations.cleanup."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable

import asyncpg

from ..config import Config
from .wiring import Integrations

dziennik = logging.getLogger("danaco_too.integrations.handlers")
Obsluga = Callable[[asyncpg.Record], Awaitable[None]]

RODZAJE = ("mail.sync", "mail.send", "calendar.sync", "integrations.cleanup")


def obslugi_integracji(integracje: Integrations, pula: asyncpg.Pool, konfiguracja: Config) -> dict[str, Obsluga]:
    async def mail_sync(zadanie: asyncpg.Record) -> None:
        wskazana = (zadanie["payload"] or {}).get("mailbox")
        nazwy = [wskazana] if wskazana else [s.name for s in integracje.settings.mailboxes]
        bledy = 0
        for nazwa in nazwy:
            try:
                wynik = await integracje.mail.sync_mailbox(nazwa, max_wiek_dni=konfiguracja.retention_third_party_content_days)
                dziennik.info("synchronizacja poczty", extra={"mailbox": nazwa, **wynik})
            except Exception as blad:  # noqa: BLE001 - błąd jednej skrzynki nie zatrzymuje pozostałych
                bledy += 1
                dziennik.warning("błąd synchronizacji skrzynki", extra={"mailbox": nazwa, "error": type(blad).__name__})
        if bledy == len(nazwy) and nazwy:
            raise RuntimeError("żadna skrzynka nie została zsynchronizowana")

    async def mail_send(zadanie: asyncpg.Record) -> None:
        await integracje.mail.send_job(zadanie)

    async def calendar_sync(zadanie: asyncpg.Record) -> None:
        await integracje.calendar.sync()

    async def cleanup(zadanie: asyncpg.Record) -> None:
        """Retencja treści osób trzecich: wiadomości i zdarzenia telefonu starsze niż okres z konfiguracji."""
        dni = konfiguracja.retention_third_party_content_days
        # wiadomość z otwartym szkicem (do zatwierdzenia albo w oknie „cofnij”) zostaje: szkic ma na nią klucz obcy (CASCADE)
        await pula.execute(
            "DELETE FROM mail_messages m WHERE m.received_at < now() - make_interval(days => $1)"
            " AND NOT EXISTS (SELECT 1 FROM mail_drafts d WHERE d.message_id = m.id"
            " AND d.state IN ('pending_approval', 'scheduled'))",
            dni,
        )
        await pula.execute("DELETE FROM phone_events WHERE occurred_at < now() - make_interval(days => $1)", dni)
        await pula.execute("DELETE FROM calendar_events WHERE ends_at < now() - interval '7 days'")

    return {"mail.sync": mail_sync, "mail.send": mail_send, "calendar.sync": calendar_sync, "integrations.cleanup": cleanup}
