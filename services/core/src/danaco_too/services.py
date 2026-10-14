"""Kontener usług rdzenia: pula bazy, centrum zdarzeń, moduły domenowe i zadanie obserwatora."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from dataclasses import dataclass, field

import asyncpg

from .agents import AgentAdapter, utworz_adapter_agentow
from .audit import AuditLog
from .config import Config
from .conversation import ConversationService
from .db import utworz_pule
from .decisions import WynikSynchronizacji, synchronizuj
from .devices import DeviceService
from .embeddings import Embedder, utworz_embedder
from .hub import EventHub
from .memory import MemoryService
from .modelgate import ModelGate, utworz_brame
from .orders import ObserwatorZlecen
from .queue import JobQueue

dziennik = logging.getLogger("danaco_too.services")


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
    orders: ObserwatorZlecen
    ostatni_blad_uwierzytelnienia: float = 0.0  # ogranicza wpisy auth.failed do jednego na sekundę
    _zadania: list[asyncio.Task[None]] = field(default_factory=list)

    async def synchronizuj_decyzje(self) -> WynikSynchronizacji:
        return await synchronizuj(self.pool, self.config.decisions_dir, self.hub)

    def uruchom_obserwatora(self) -> None:
        """Pętla w tle: eksport decyzji, zlecenia, zadania utknięte w kolejce (interwał sync_interval_s > 0)."""
        if self.config.sync_interval_s > 0 and not self._zadania:
            self._zadania.append(asyncio.create_task(self._petla(), name="danaco-too-obserwator"))

    async def _petla(self) -> None:
        while True:
            try:
                await self.synchronizuj_decyzje()
                self.orders.odpytaj()
                await self.queue.reclaim_stale()
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - obserwator nie może przerwać usługi
                dziennik.exception("błąd pętli obserwatora")
            await asyncio.sleep(self.config.sync_interval_s)

    async def zamknij(self) -> None:
        for zadanie in self._zadania:
            zadanie.cancel()
        for zadanie in self._zadania:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await zadanie
        await self.conversations.shutdown()
        await self.pool.close()


async def zbuduj_uslugi(
    konfiguracja: Config,
    *,
    pula: asyncpg.Pool | None = None,
    brama_modelu: ModelGate | None = None,
    adapter_agentow: AgentAdapter | None = None,
    embedder: Embedder | None = None,
) -> Services:
    """Buduje usługi; argumenty nazwane pozwalają podmienić adaptery (mocki w testach)."""
    pula = pula or await utworz_pule(konfiguracja)
    hub = EventHub(konfiguracja.event_buffer, konfiguracja.subscriber_queue_limit)
    audyt = AuditLog(pula)
    embedder = embedder or utworz_embedder(konfiguracja)
    brama = brama_modelu or utworz_brame(konfiguracja)
    return Services(
        config=konfiguracja,
        pool=pula,
        hub=hub,
        audit=audyt,
        devices=DeviceService(pula, konfiguracja, hub),
        memory=MemoryService(pula, konfiguracja, embedder),
        queue=JobQueue(pula),
        conversations=ConversationService(pula, konfiguracja, hub, audyt, brama),
        agents=adapter_agentow or utworz_adapter_agentow(konfiguracja),
        orders=ObserwatorZlecen(konfiguracja.orders_dir, hub),
    )
