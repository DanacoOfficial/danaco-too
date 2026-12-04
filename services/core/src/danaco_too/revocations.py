# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Nasłuch odwołań urządzeń: `pg_notify('too_revoke', <deviceId>)` → zamknięcie strumieni WS/SSE w tym procesie.

`DeviceService.revoke` zamyka strumienie tylko w procesie, który wykonał odwołanie. Odwołanie z konsoli administracyjnej
(`python -m danaco_too.admin revoke`) albo z drugiego procesu API odbywa się w innym procesie, więc rdzeń nasłuchuje
kanału PostgreSQL na osobnym połączeniu i wywołuje `EventHub.disconnect_device`. Po utracie połączenia nasłuch jest
wznawiany; odwołania z czasu przerwy nadrabia okresowe sprawdzenie `devices.revoked_at` w pętlach strumieni (ws.py).
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import uuid
from typing import Any

import asyncpg

from .config import Config
from .devices import KANAL_ODWOLAN
from .hub import EventHub

dziennik = logging.getLogger("danaco_too.revocations")
ODSTEP_PONOWIENIA_S = 5.0


class NasluchOdwolan:
    def __init__(self, konfiguracja: Config, hub: EventHub, *, ponowienie_s: float = ODSTEP_PONOWIENIA_S) -> None:
        self.konfiguracja = konfiguracja
        self.hub = hub
        self.ponowienie_s = ponowienie_s
        self._zadanie: asyncio.Task[None] | None = None
        self.gotowy = asyncio.Event()

    def start(self) -> None:
        if self._zadanie is None:
            self._zadanie = asyncio.create_task(self._petla(), name="danaco-too-nasluch-odwolan")

    async def zatrzymaj(self) -> None:
        if self._zadanie is not None:
            self._zadanie.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._zadanie
            self._zadanie = None

    def _odbierz(self, _polaczenie: Any, _pid: int, _kanal: str, tresc: str) -> None:
        try:
            identyfikator = str(uuid.UUID(tresc.strip()))
        except ValueError:
            return
        self.hub.disconnect_device(identyfikator)

    async def _petla(self) -> None:
        while True:
            polaczenie = None
            try:
                polaczenie = await asyncpg.connect(**self.konfiguracja.pg_polaczenie())
                await polaczenie.add_listener(KANAL_ODWOLAN, self._odbierz)
                self.gotowy.set()
                while not polaczenie.is_closed():
                    await asyncio.sleep(1.0)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - utrata połączenia = ponowna próba
                dziennik.warning("nasłuch odwołań przerwany, ponawiam")
            finally:
                self.gotowy.clear()
                if polaczenie is not None:
                    with contextlib.suppress(Exception):
                        await polaczenie.close()
            await asyncio.sleep(self.ponowienie_s)
