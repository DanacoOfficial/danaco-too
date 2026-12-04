# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Planista: cyklicznie zakłada zadania integracji w kolejce (z kluczem deduplikacji — jedno oczekujące na rodzaj)."""

from __future__ import annotations

import asyncio
import contextlib
import logging

from danaco_too.errors import ApiError
from danaco_too.integrations.settings import IntegrationsConfig
from danaco_too.memory_review import zaplanuj_przeglad
from danaco_too.queue import JobQueue

dziennik = logging.getLogger("danaco_too_worker.scheduler")
DOBA_S = 86400
KROK_MIN_S = 1.0  # najkrótszy odstęp między obiegami pętli planisty


async def zaplanuj_raz(kolejka: JobQueue, ustawienia: IntegrationsConfig, *, z_kalendarzem: bool, sprzatanie: bool) -> list[str]:
    """Zakłada zadania cykliczne; zwraca rodzaje faktycznie dodane (pomija te, które już czekają)."""
    plan: list[tuple[str, str]] = [("mail.sync", "Odświeżenie poczty")]
    if z_kalendarzem:
        plan.append(("calendar.sync", "Odświeżenie kalendarza"))
    if sprzatanie:
        plan.append(("integrations.cleanup", "Retencja treści osób trzecich"))
    dodane: list[str] = []
    for rodzaj, tytul in plan:
        try:
            await kolejka.enqueue(rodzaj, {}, title=tytul, created_by="system:planista", dedupe_key=rodzaj)
            dodane.append(rodzaj)
        except ApiError:
            pass  # E_CONFLICT: zadanie tego rodzaju już czeka
    return dodane


async def petla(kolejka: JobQueue, ustawienia: IntegrationsConfig) -> None:
    z_kalendarzem = bool(ustawienia.caldav_url)
    od_sprzatania = DOBA_S  # pierwsze sprzątanie przy starcie
    od_przegladu = DOBA_S  # samoleczenie łańcucha memory.review: przy starcie i raz na dobę
    # sync_interval_s <= 0 wyłącza cykliczny sync integracji (mail/kalendarz/sprzątanie) — bez tego krok spadłby do
    # KROK_MIN_S i planista zakładałby mail.sync co 1 s. Samoleczenie przeglądu pamięci (raz na dobę) działa dalej.
    planuj_integracje = ustawienia.sync_interval_s > 0
    krok = max(KROK_MIN_S, ustawienia.sync_interval_s) if planuj_integracje else float(DOBA_S)
    while True:
        if planuj_integracje:
            try:
                dodane = await zaplanuj_raz(kolejka, ustawienia, z_kalendarzem=z_kalendarzem, sprzatanie=od_sprzatania >= DOBA_S)
                if "integrations.cleanup" in dodane:
                    od_sprzatania = 0
                dziennik.info("zaplanowano zadania", extra={"kinds": dodane})
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - planista nie może przerwać workera
                dziennik.exception("błąd planisty")
        if od_przegladu >= DOBA_S:
            try:
                # samoplanujący się łańcuch przeglądu pamięci mógł się urwać (błąd planowania, usunięte zadanie)
                if await zaplanuj_przeglad(kolejka):
                    dziennik.info("zaplanowano przegląd pamięci")
                od_przegladu = 0
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - kolejny obieg ponowi próbę
                dziennik.exception("błąd planowania przeglądu pamięci")
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(asyncio.Event().wait(), timeout=krok)
        od_sprzatania += krok
        od_przegladu += krok
