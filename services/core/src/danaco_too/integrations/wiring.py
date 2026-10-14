"""Złożenie integracji z usług rdzenia (pula, kolejka, audyt, centrum zdarzeń) i ustawień."""

from __future__ import annotations

from dataclasses import dataclass, replace

import asyncpg
import httpx

from ..audit import AuditLog
from ..config import Config
from ..modelgate import utworz_brame
from ..queue import JobQueue
from .agenda import CalendarService
from .caldav import CalDavClient
from .classifier import ContentModel, GateContentModel
from .context import ContextService
from .jmap import JmapClient
from .mail import DraftModel, GateDraftModel, MailService
from .notify import PrzekaznikPowiadomien
from .phone import PhoneEventService
from .settings import IntegrationsConfig, wczytaj_ustawienia


@dataclass
class Integrations:
    settings: IntegrationsConfig
    mail: MailService
    calendar: CalendarService
    context: ContextService
    phone: PhoneEventService
    relay: PrzekaznikPowiadomien | None


def zbuduj_integracje(
    pula: asyncpg.Pool, kolejka: JobQueue, audyt: AuditLog, config: Config, hub=None, *,
    ustawienia: IntegrationsConfig | None = None, jmap_transport: httpx.AsyncBaseTransport | None = None,
    caldav_transport: httpx.AsyncBaseTransport | None = None, klasyfikator: ContentModel | None = None,
    model_szkicow: DraftModel | None = None, strefa: str = "Europe/Warsaw",
) -> Integrations:  # fmt: skip
    """Buduje integracje; transporty i modele można podmienić (atrapy w testach)."""
    ustawienia = ustawienia or wczytaj_ustawienia()
    if klasyfikator is None and config.model_mode == "cli":
        brama = utworz_brame(replace(config, model_place="danaco-too/classifier"))
        klasyfikator = GateContentModel(brama) if brama else None
    if model_szkicow is None and config.model_mode == "cli":
        brama = utworz_brame(replace(config, model_place="danaco-too/drafter"))
        model_szkicow = GateDraftModel(brama) if brama else None

    def jmap(nazwa: str) -> JmapClient:
        try:
            skrzynka = ustawienia.mailbox(nazwa)
        except KeyError as blad:
            raise ValueError(f"nieznana skrzynka: {nazwa}") from blad
        return JmapClient(ustawienia.jmap_url, nazwa, skrzynka.user, skrzynka.password, transport=jmap_transport)

    caldav = (
        CalDavClient(ustawienia.caldav_url, ustawienia.caldav_user, ustawienia.caldav_password, strefa=strefa, transport=caldav_transport)
        if ustawienia.caldav_url else None
    )  # fmt: skip
    return Integrations(
        settings=ustawienia,
        mail=MailService(pula, kolejka, audyt, ustawienia, jmap, klasyfikator=klasyfikator, model_szkicow=model_szkicow),
        calendar=CalendarService(pula, ustawienia, caldav, strefa),
        context=ContextService(pula),
        phone=PhoneEventService(pula, ustawienia, klasyfikator),
        relay=PrzekaznikPowiadomien(pula, hub) if hub is not None else None,
    )
