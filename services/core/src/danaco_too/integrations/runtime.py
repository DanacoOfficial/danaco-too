# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Zadanie tła w procesie API: przekazuje powiadomienia z outbox (zapisane przez workera) do centrum zdarzeń."""

from __future__ import annotations

import asyncio
import contextlib
import logging

from starlette.applications import Starlette

from ..services import Services
from .wiring import zbuduj_integracje

dziennik = logging.getLogger("danaco_too.integrations.runtime")
ODSTEP_PRZEKAZNIKA_S = 2.0


async def _petla(aplikacja: Starlette, uslugi: Services) -> None:
    while True:
        try:
            integracje = getattr(aplikacja.state, "integrations", None)
            if integracje is None:
                integracje = zbuduj_integracje(uslugi.pool, uslugi.queue, uslugi.audit, uslugi.config, uslugi.hub, broker=uslugi.broker)
                aplikacja.state.integrations = integracje
            uslugi.integrations = integracje  # narzędzia modelu (mail.list/calendar.list) czytają integracje z usług
            if integracje.relay is not None:
                await integracje.relay.oproznij()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - przekaźnik nie może przerwać usługi
            dziennik.exception("błąd przekaźnika powiadomień")
        await _pauza(ODSTEP_PRZEKAZNIKA_S)


async def _pauza(sekundy: float) -> None:
    with contextlib.suppress(TimeoutError):
        await asyncio.wait_for(asyncio.Event().wait(), timeout=sekundy)


def uruchom(aplikacja: Starlette, uslugi: Services | None) -> asyncio.Task[None] | None:
    """Startuje przekaźnik, gdy obserwator rdzenia jest włączony (sync_interval_s > 0)."""
    if uslugi is None or uslugi.config.sync_interval_s <= 0:
        return None
    return asyncio.create_task(_petla(aplikacja, uslugi), name="danaco-too-przekaznik-powiadomien")


async def zatrzymaj(zadanie: asyncio.Task[None] | None) -> None:
    if zadanie is None:
        return
    zadanie.cancel()
    with contextlib.suppress(asyncio.CancelledError, Exception):
        await zadanie
