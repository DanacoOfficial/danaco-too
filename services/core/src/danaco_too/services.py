# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/services.py
# Responsibility:   Implements services.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Kontener usług rdzenia: pula bazy, centrum zdarzeń, moduły domenowe i zadanie obserwatora."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

import asyncpg
import httpx

from .agents import AgentAdapter, create_adapter_agents
from .audit import AuditLog
from .config import Config
from .conversation import ConversationService
from .credential_store import Vault
from .credential_store_check import Checker
from .db import create_pool
from .decisions import SyncResult, synchronize
from .devices import DeviceService
from .embeddings import Embedder, create_embedder
from .hub import EventHub
from .memory import MemoryService
from .memory_review import ListenerNotifications
from .model_accounts import AccountQueue, RotatingGate
from .modelgate import ModelGate, create_gate
from .orders import OrderWatcher
from .privilege_broker import Launcher, PrivilegeBroker
from .queue import JobQueue
from .tools import DeviceActionRelay, ToolExecutor, build_server_handlers
from .voice import Speech, VoiceService, create_voice

log = logging.getLogger("danaco_too.services")
STEP_LOG_INTERVAL_S = 60.0  # Powtarzający się błąd tego samego kroku obserwatora trafia do dziennika najwyżej raz na minutę.


@dataclass
class Services:
    config: Config
    pool: asyncpg.Pool
    hub: EventHub
    audit: AuditLog
    devices: DeviceService
    memory: MemoryService
    queue: JobQueue
    conversations: ConversationService
    agents: AgentAdapter | None
    orders: OrderWatcher
    voice: VoiceService | None = None
    listener: ListenerNotifications | None = None
    vault: Vault | None = None  # Sekcja obejmuje „Dostępy”: magazyn poświadczeń, broker uprawnień, sprawdzanie.
    broker: PrivilegeBroker | None = None
    checker: Checker | None = None
    model_accounts: AccountQueue | None = None  # Pole przechowuje kolejkę kont modelu i historię rotacji (stan dla /api/status i panelu).
    relay: DeviceActionRelay | None = None  # Adapter device.action/device.action.result (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Wykonanie narzędzi”).
    integrations: Any = None  # Integracje (poczta, kalendarz) — ustawiane po starcie; narzędzia modelu czytają je leniwie.
    last_authentication_error: float = 0.0  # Ogranicza wpisy auth.failed do jednego na sekundę.
    _tasks: list[asyncio.Task[None]] = field(default_factory=list)
    _last_step_log: dict[str, float] = field(default_factory=dict)

    async def save_turn_in_memory(self, conversation_id: str, question: str, answer: str) -> None:
        """Po zakończonej turze zapisujemy krótkotrwały wpis pamięci (z osadzeniem), źródło `conversation`."""
        if not self.config.memory_capture_turns:
            return
        content = f"Pytanie: {question.strip()}\nOdpowiedź: {answer.strip()}"[:7900]
        line = await self.memory.write("short_term", content, source="conversation", confidence=0.7,
                                         conversation_id=conversation_id)  # fmt: skip
        await self.audit.record("system", "memory.capture", "change", "ok", plane="system",
                                params={"memoryId": str(line["id"]), "length": len(content)},
                                conversation_id=conversation_id)  # fmt: skip

    async def sync_decisions(self) -> SyncResult:
        return await synchronize(self.pool, self.config.decisions_dir, self.hub)

    def start_watcher(self) -> None:
        """Pętla w tle obsługuje eksport decyzji, zlecenia i zadania utknięte w kolejce (interwał sync_interval_s > 0)."""
        if self.listener is not None:
            self.listener.start()
        if self.config.sync_interval_s > 0 and not self._tasks:
            self._tasks.append(asyncio.create_task(self._loop(), name="danaco-too-observer"))

    async def _watcher_step(self, name: str, step: Callable[[], Awaitable[object] | object]) -> None:
        """Jeden krok pętli w osobnym try/except: błąd decyzji nie blokuje zleceń ani odzyskiwania zadań z kolejki."""
        try:
            result = step()
            if isinstance(result, Awaitable):
                await result
        except asyncio.CancelledError:
            raise
        except Exception:
            now = time.monotonic()
            if now - self._last_step_log.get(name, -STEP_LOG_INTERVAL_S) >= STEP_LOG_INTERVAL_S:
                self._last_step_log[name] = now
                log.exception("błąd kroku pętli obserwatora", extra={"step": name})

    async def _loop(self) -> None:
        while True:
            await self._watcher_step("decisions", self.sync_decisions)
            await self._watcher_step("orders", self.orders.poll)
            await self._watcher_step("queue.reclaim_stale", self.queue.reclaim_stale)
            await asyncio.sleep(self.config.sync_interval_s)

    async def close(self) -> None:
        for task in self._tasks:
            task.cancel()
        for task in self._tasks:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        if self.listener is not None:
            await self.listener.stop()
        await self.conversations.shutdown()
        await self.pool.close()


async def build_services(
    configuration: Config,
    *,
    pool: asyncpg.Pool | None = None,
    model_gate: ModelGate | None = None,
    adapter_agents: AgentAdapter | None = None,
    embedder: Embedder | None = None,
    speech: Speech | None = None,
    launcher: Launcher | None = None,
    jmap_transport: httpx.AsyncBaseTransport | None = None,
) -> Services:
    """Buduje usługi; argumenty nazwane pozwalają podmienić adaptery (mocki w testach)."""
    pool = pool or await create_pool(configuration)
    hub = EventHub(configuration.event_buffer, configuration.subscriber_queue_limit)
    audit = AuditLog(pool)
    embedder = embedder or create_embedder(configuration)
    account_queue = AccountQueue(
        configuration.model_accounts_state_file, configuration.data_dir, path_rules=configuration.model_accounts_rules_file,
        threshold=configuration.model_accounts_threshold, max_age_s=configuration.model_accounts_max_state_age_s,
    )  # fmt: skip
    gate = model_gate or create_gate(configuration)
    if gate is not None and model_gate is None and configuration.model_rotation:
        gate = RotatingGate(gate, account_queue, configuration.model_rotation_max_attempts)
    vault = Vault(pool, configuration.credentials_key_file)
    broker = PrivilegeBroker(
        vault, audit, launcher, default_timeout_s=configuration.broker_timeout_s, fallback_path=configuration.fallback_path
    )
    services = Services(
        vault=vault,
        broker=broker,
        checker=Checker(broker, configuration, configuration.jmap_url, jmap_transport=jmap_transport),
        config=configuration,
        pool=pool,
        hub=hub,
        audit=audit,
        devices=DeviceService(pool, configuration, hub),
        memory=MemoryService(pool, configuration, embedder),
        queue=JobQueue.from_config(pool, configuration),
        conversations=ConversationService(pool, configuration, hub, audit, gate),
        agents=adapter_agents or create_adapter_agents(configuration),
        orders=OrderWatcher(configuration.orders_dir, hub),
        voice=VoiceService(speech, configuration) if speech is not None else create_voice(configuration),
        listener=ListenerNotifications(configuration, hub),
        model_accounts=account_queue,
    )
    services.conversations.after_turn = services.save_turn_in_memory
    # Wykonawca narzędzi modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”): narzędzia serwerowe z usług rdzenia, narzędzia urządzeń przez adapter
    # device.action. Używany WYŁĄCZNIE w turach Danaco Official (conversation.py przekazuje official_initiated=True).
    relay = DeviceActionRelay(
        lambda device_id, payload: hub.publish("device.action", device_id, payload), timeout_s=configuration.tools_timeout_s
    )
    services.relay = relay
    services.conversations.tools = ToolExecutor(
        build_server_handlers(services, integration_provider=lambda: services.integrations), relay
    )  # fmt: skip
    return services

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
