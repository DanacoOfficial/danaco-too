# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/runtime.py
# Responsibility:   Implements runtime.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Zadanie tła w procesie API: przekazuje powiadomienia z outbox (zapisane przez workera) do centrum zdarzeń."""

from __future__ import annotations

import asyncio
import contextlib
import logging

from starlette.applications import Starlette

from ..services import Services
from .wiring import build_integrations

log = logging.getLogger("danaco_too.integrations.runtime")
INTERVAL_RELAY_S = 2.0


async def _loop(app: Starlette, services: Services) -> None:
    while True:
        try:
            integrations = getattr(app.state, "integrations", None)
            if integrations is None:
                integrations = build_integrations(services.pool, services.queue, services.audit, services.config, services.hub, broker=services.broker)
                app.state.integrations = integrations
            services.integrations = integrations  # narzędzia modelu (mail.list/calendar.list) czytają integracje z usług
            if integrations.relay is not None:
                await integrations.relay.empty()
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("błąd przekaźnika powiadomień")
        await _pause(INTERVAL_RELAY_S)


async def _pause(seconds: float) -> None:
    with contextlib.suppress(TimeoutError):
        await asyncio.wait_for(asyncio.Event().wait(), timeout=seconds)


def run(app: Starlette, services: Services | None) -> asyncio.Task[None] | None:
    """Startuje przekaźnik, gdy obserwator rdzenia jest włączony (sync_interval_s > 0)."""
    if services is None or services.config.sync_interval_s <= 0:
        return None
    return asyncio.create_task(_loop(app, services), name="danaco-too-relay-notifications")


async def stop(task: asyncio.Task[None] | None) -> None:
    if task is None:
        return
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError, Exception):
        await task

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
