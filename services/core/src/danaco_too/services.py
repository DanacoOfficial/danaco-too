# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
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

from .access_vault import Sejf
from .access_vault_check import Sprawdzacz
from .agents import AgentAdapter, utworz_adapter_agentow
from .audit import AuditLog
from .config import Config
from .conversation import ConversationService
from .db import utworz_pule
from .decisions import WynikSynchronizacji, synchronizuj
from .devices import DeviceService
from .embeddings import Embedder, utworz_embedder
from .hub import EventHub
from .integrations.settings import wczytaj_ustawienia
from .memory import MemoryService
from .memory_review import NasluchPowiadomien
from .model_accounts import KolejkaKont, RotujacaBrama
from .modelgate import ModelGate, utworz_brame
from .orders import ObserwatorZlecen
from .privilege_broker import PrivilegeBroker, Uruchamiacz
from .queue import JobQueue
from .tools import MostZdarzenUrzadzenia, WykonawcaNarzedzi, zbuduj_handlery_serwerowe
from .voice import Mowa, VoiceService, utworz_glos

dziennik = logging.getLogger("danaco_too.services")
ODSTEP_LOGU_KROKU_S = 60.0  # powtarzający się błąd tego samego kroku obserwatora trafia do dziennika najwyżej raz na minutę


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
    voice: VoiceService | None = None
    nasluch: NasluchPowiadomien | None = None
    sejf: Sejf | None = None  # „Dostępy”: sejf poświadczeń, broker uprawnień, sprawdzanie
    broker: PrivilegeBroker | None = None
    sprawdzacz: Sprawdzacz | None = None
    konta_modelu: KolejkaKont | None = None  # kolejka kont modelu i historia rotacji (stan dla /api/status i panelu)
    most: MostZdarzenUrzadzenia | None = None  # most device.action/device.action.result (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Wykonanie narzędzi”)
    integrations: Any = None  # integracje (poczta, kalendarz) — ustawiane po starcie; narzędzia modelu czytają je leniwie
    ostatni_blad_uwierzytelnienia: float = 0.0  # ogranicza wpisy auth.failed do jednego na sekundę
    _zadania: list[asyncio.Task[None]] = field(default_factory=list)
    _ostatni_log_kroku: dict[str, float] = field(default_factory=dict)

    async def zapisz_ture_w_pamieci(self, conversation_id: str, pytanie: str, odpowiedz: str) -> None:
        """Po zakończonej turze: krótkotrwały wpis pamięci (z osadzeniem), źródło `conversation`."""
        if not self.config.memory_capture_turns:
            return
        tresc = f"Pytanie: {pytanie.strip()}\nOdpowiedź: {odpowiedz.strip()}"[:7900]
        wiersz = await self.memory.write("short_term", tresc, source="conversation", confidence=0.7,
                                         conversation_id=conversation_id)  # fmt: skip
        await self.audit.record("system", "memory.capture", "change", "ok", plane="system",
                                params={"memoryId": str(wiersz["id"]), "length": len(tresc)},
                                conversation_id=conversation_id)  # fmt: skip

    async def synchronizuj_decyzje(self) -> WynikSynchronizacji:
        return await synchronizuj(self.pool, self.config.decisions_dir, self.hub)

    def uruchom_obserwatora(self) -> None:
        """Pętla w tle: eksport decyzji, zlecenia, zadania utknięte w kolejce (interwał sync_interval_s > 0)."""
        if self.nasluch is not None:
            self.nasluch.start()
        if self.config.sync_interval_s > 0 and not self._zadania:
            self._zadania.append(asyncio.create_task(self._petla(), name="danaco-too-obserwator"))

    async def _krok_obserwatora(self, nazwa: str, krok: Callable[[], Awaitable[object] | object]) -> None:
        """Jeden krok pętli w osobnym try/except: błąd decyzji nie blokuje zleceń ani odzyskiwania zadań z kolejki."""
        try:
            wynik = krok()
            if isinstance(wynik, Awaitable):
                await wynik
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - obserwator nie może przerwać usługi
            teraz = time.monotonic()
            if teraz - self._ostatni_log_kroku.get(nazwa, -ODSTEP_LOGU_KROKU_S) >= ODSTEP_LOGU_KROKU_S:
                self._ostatni_log_kroku[nazwa] = teraz
                dziennik.exception("błąd kroku pętli obserwatora", extra={"step": nazwa})

    async def _petla(self) -> None:
        while True:
            await self._krok_obserwatora("decisions", self.synchronizuj_decyzje)
            await self._krok_obserwatora("orders", self.orders.odpytaj)
            await self._krok_obserwatora("queue.reclaim_stale", self.queue.reclaim_stale)
            await asyncio.sleep(self.config.sync_interval_s)

    async def zamknij(self) -> None:
        for zadanie in self._zadania:
            zadanie.cancel()
        for zadanie in self._zadania:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await zadanie
        if self.nasluch is not None:
            await self.nasluch.zatrzymaj()
        await self.conversations.shutdown()
        await self.pool.close()


async def zbuduj_uslugi(
    konfiguracja: Config,
    *,
    pula: asyncpg.Pool | None = None,
    brama_modelu: ModelGate | None = None,
    adapter_agentow: AgentAdapter | None = None,
    embedder: Embedder | None = None,
    mowa: Mowa | None = None,
    uruchamiacz: Uruchamiacz | None = None,
    jmap_transport: httpx.AsyncBaseTransport | None = None,
) -> Services:
    """Buduje usługi; argumenty nazwane pozwalają podmienić adaptery (mocki w testach)."""
    pula = pula or await utworz_pule(konfiguracja)
    hub = EventHub(konfiguracja.event_buffer, konfiguracja.subscriber_queue_limit)
    audyt = AuditLog(pula)
    embedder = embedder or utworz_embedder(konfiguracja)
    kolejka_kont = KolejkaKont(
        konfiguracja.model_accounts_state_file, konfiguracja.data_dir, sciezka_regul=konfiguracja.model_accounts_rules_file,
        prog=konfiguracja.model_accounts_threshold,
    )  # fmt: skip
    brama = brama_modelu or utworz_brame(konfiguracja)
    if brama is not None and brama_modelu is None and konfiguracja.model_rotation:
        brama = RotujacaBrama(brama, kolejka_kont, konfiguracja.model_rotation_max_attempts)
    sejf = Sejf(pula, konfiguracja.credentials_key_file)
    broker = PrivilegeBroker(sejf, audyt, uruchamiacz)
    uslugi = Services(
        sejf=sejf,
        broker=broker,
        sprawdzacz=Sprawdzacz(broker, konfiguracja, wczytaj_ustawienia().jmap_url, jmap_transport=jmap_transport),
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
        voice=VoiceService(mowa, konfiguracja) if mowa is not None else utworz_glos(konfiguracja),
        nasluch=NasluchPowiadomien(konfiguracja, hub),
        konta_modelu=kolejka_kont,
    )
    uslugi.conversations.po_turze = uslugi.zapisz_ture_w_pamieci
    # Wykonawca narzędzi modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): narzędzia serwerowe z usług rdzenia, narzędzia urządzeń przez most
    # device.action. Używany WYŁĄCZNIE w turach właściciela (conversation.py przekazuje owner_initiated=True).
    most = MostZdarzenUrzadzenia(lambda device_id, ladunek: hub.publish("device.action", device_id, ladunek))
    uslugi.most = most
    uslugi.conversations.narzedzia = WykonawcaNarzedzi(
        zbuduj_handlery_serwerowe(uslugi, dostawca_integracji=lambda: uslugi.integrations), most
    )  # fmt: skip
    return uslugi
