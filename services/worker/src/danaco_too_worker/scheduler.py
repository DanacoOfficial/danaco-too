# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/worker/src/danaco_too_worker/scheduler.py
# Responsibility:   Implements scheduler.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Planista: cyklicznie zakłada zadania integracji w kolejce (z kluczem deduplikacji — jedno oczekujące na rodzaj)."""

from __future__ import annotations

import asyncio
import contextlib
import logging

from danaco_too.errors import ApiError
from danaco_too.integrations.settings import IntegrationsConfig
from danaco_too.memory_review import schedule_review
from danaco_too.queue import JobQueue

log = logging.getLogger("danaco_too_worker.scheduler")
DAY_S = 86400
STEP_MIN_S = 1.0  # To jest najkrótszy odstęp między obiegami pętli planisty.


async def schedule_once(queue: JobQueue, settings: IntegrationsConfig, *, with_calendar: bool, cleanup: bool) -> list[str]:
    """Zakłada zadania cykliczne; zwraca rodzaje faktycznie dodane (pomija te, które już czekają)."""
    plan: list[tuple[str, str]] = [("mail.sync", "Odświeżenie poczty")]
    if with_calendar:
        plan.append(("calendar.sync", "Odświeżenie kalendarza"))
    if cleanup:
        plan.append(("integrations.cleanup", "Retencja treści osób trzecich"))
    added: list[str] = []
    for kind, title in plan:
        try:
            await queue.enqueue(kind, {}, title=title, created_by="system:scheduler", dedupe_key=kind)
            added.append(kind)
        except ApiError:
            pass  # E_CONFLICT: zadanie tego rodzaju już czeka.
    return added


async def loop(queue: JobQueue, settings: IntegrationsConfig) -> None:
    with_calendar = bool(settings.caldav_url)
    since_cleanup = DAY_S  # Wartość powoduje pierwsze sprzątanie przy starcie.
    since_overview = DAY_S  # Wartość powoduje samoleczenie łańcucha memory.review: przy starcie i raz na dobę.
    # `sync_interval_s` <= 0 wyłącza cykliczny sync integracji (mail/kalendarz/sprzątanie) — bez tego krok spadłby do
    # STEP_MIN_S i planista zakładałby mail.sync co 1 s. Samoleczenie przeglądu pamięci (raz na dobę) działa dalej.
    schedule_integrations = settings.sync_interval_s > 0
    step = max(STEP_MIN_S, settings.sync_interval_s) if schedule_integrations else float(DAY_S)
    while True:
        if schedule_integrations:
            try:
                added = await schedule_once(queue, settings, with_calendar=with_calendar, cleanup=since_cleanup >= DAY_S)
                if "integrations.cleanup" in added:
                    since_cleanup = 0
                log.info("zaplanowano zadania", extra={"kinds": added})
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("błąd planisty")
        if since_overview >= DAY_S:
            try:
                # Samoplanujący się łańcuch przeglądu pamięci mógł się urwać (błąd planowania, usunięte zadanie).
                if await schedule_review(queue):
                    log.info("zaplanowano przegląd pamięci")
                since_overview = 0
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("błąd planowania przeglądu pamięci")
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(asyncio.Event().wait(), timeout=step)
        since_cleanup += step
        since_overview += step

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
