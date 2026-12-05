# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/handlers.py
# Responsibility:   Implements handlers.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Zadania kolejki integracji (worker): mail.sync, mail.send, calendar.sync, integrations.cleanup."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable

import asyncpg

from ..config import Config
from .wiring import Integrations

log = logging.getLogger("danaco_too.integrations.handlers")
Handler = Callable[[asyncpg.Record], Awaitable[None]]

KINDS = ("mail.sync", "mail.send", "calendar.sync", "integrations.cleanup")


def integration_handlers(integrations: Integrations, pool: asyncpg.Pool, configuration: Config) -> dict[str, Handler]:
    async def mail_sync(task: asyncpg.Record) -> None:
        indicated = (task["payload"] or {}).get("mailbox")
        names = [indicated] if indicated else [s.name for s in integrations.settings.mailboxes]
        errors = 0
        for name in names:
            try:
                result = await integrations.mail.sync_mailbox(name, max_age_days=configuration.retention_third_party_content_days)
                log.info("synchronizacja poczty", extra={"mailbox": name, **result})
            except Exception as error:  # noqa: BLE001 - błąd jednej skrzynki nie zatrzymuje pozostałych
                errors += 1
                log.warning("błąd synchronizacji skrzynki", extra={"mailbox": name, "error": type(error).__name__})
        if errors == len(names) and names:
            raise RuntimeError("żadna skrzynka nie została zsynchronizowana")

    async def mail_send(task: asyncpg.Record) -> None:
        await integrations.mail.send_job(task)

    async def calendar_sync(task: asyncpg.Record) -> None:
        await integrations.calendar.sync()

    async def cleanup(task: asyncpg.Record) -> None:
        """Retencja treści osób trzecich: wiadomości i zdarzenia telefonu starsze niż okres z konfiguracji."""
        days = configuration.retention_third_party_content_days
        # wiadomość z otwartym szkicem (do zatwierdzenia albo w oknie „cofnij”) zostaje: szkic ma na nią klucz obcy (CASCADE)
        await pool.execute(
            "DELETE FROM mail_messages m WHERE m.received_at < now() - make_interval(days => $1)"
            " AND NOT EXISTS (SELECT 1 FROM mail_drafts d WHERE d.message_id = m.id"
            " AND d.state IN ('pending_approval', 'scheduled'))",
            days,
        )
        await pool.execute("DELETE FROM phone_events WHERE occurred_at < now() - make_interval(days => $1)", days)
        await pool.execute("DELETE FROM calendar_events WHERE ends_at < now() - interval '7 days'")

    return {"mail.sync": mail_sync, "mail.send": mail_send, "calendar.sync": calendar_sync, "integrations.cleanup": cleanup}

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
