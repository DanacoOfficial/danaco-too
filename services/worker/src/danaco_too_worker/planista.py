"""Planista: cyklicznie zakłada zadania integracji w kolejce (z kluczem deduplikacji — jedno oczekujące na rodzaj)."""

from __future__ import annotations

import asyncio
import contextlib
import logging

from danaco_too.errors import ApiError
from danaco_too.integrations.settings import IntegrationsConfig
from danaco_too.queue import JobQueue

dziennik = logging.getLogger("danaco_too_worker.planista")
DOBA_S = 86400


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
    krok = max(1.0, ustawienia.sync_interval_s)
    while True:
        try:
            dodane = await zaplanuj_raz(kolejka, ustawienia, z_kalendarzem=z_kalendarzem, sprzatanie=od_sprzatania >= DOBA_S)
            if "integrations.cleanup" in dodane:
                od_sprzatania = 0
            dziennik.info("zaplanowano zadania", extra={"kinds": dodane})
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - planista nie może przerwać workera
            dziennik.exception("błąd planisty")
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(asyncio.Event().wait(), timeout=krok)
        od_sprzatania += krok
