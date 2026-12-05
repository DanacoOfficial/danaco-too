# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/revocations.py
# Responsibility:   Implements revocations.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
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
from .devices import CHANNEL_REVOCATIONS
from .hub import EventHub

log = logging.getLogger("danaco_too.revocations")


class ListenerRevocations:
    def __init__(self, configuration: Config, hub: EventHub, *, retry_s: float | None = None) -> None:
        self.configuration = configuration
        self.hub = hub
        self.retry_s = configuration.revocation_retry_interval_s if retry_s is None else retry_s
        self._task: asyncio.Task[None] | None = None
        self.ready = asyncio.Event()

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._loop(), name="danaco-too-listener-revocations")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._task
            self._task = None

    def _receive(self, _connection: Any, _pid: int, _channel: str, content: str) -> None:
        try:
            identifier = str(uuid.UUID(content.strip()))
        except ValueError:
            return
        self.hub.disconnect_device(identifier)

    async def _loop(self) -> None:
        while True:
            connection = None
            try:
                connection = await asyncpg.connect(**self.configuration.pg_connection())
                await connection.add_listener(CHANNEL_REVOCATIONS, self._receive)
                self.ready.set()
                while not connection.is_closed():
                    await asyncio.sleep(1.0)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - utrata połączenia = ponowna próba
                log.warning("nasłuch odwołań przerwany, ponawiam")
            finally:
                self.ready.clear()
                if connection is not None:
                    with contextlib.suppress(Exception):
                        await connection.close()
            await asyncio.sleep(self.retry_s)

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
