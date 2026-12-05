# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Złożenie integracji z usług rdzenia (pula, kolejka, audyt, centrum zdarzeń) i ustawień."""

from __future__ import annotations

from dataclasses import dataclass, replace

import asyncpg
import httpx

from ..access_vault import Sejf
from ..audit import AuditLog
from ..config import Config
from ..errors import ApiError
from ..modelgate import utworz_brame
from ..privilege_broker import PrivilegeBroker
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
    broker: PrivilegeBroker | None = None


def zbuduj_integracje(
    pula: asyncpg.Pool, kolejka: JobQueue, audyt: AuditLog, config: Config, hub=None, *,
    ustawienia: IntegrationsConfig | None = None, jmap_transport: httpx.AsyncBaseTransport | None = None,
    caldav_transport: httpx.AsyncBaseTransport | None = None, klasyfikator: ContentModel | None = None,
    model_szkicow: DraftModel | None = None, strefa: str = "Europe/Warsaw", broker: PrivilegeBroker | None = None,
) -> Integrations:  # fmt: skip
    """Buduje integracje; transporty i modele można podmienić (atrapy w testach).

    Hasła skrzynek pochodzą z sejfu „Dostępy” (broker); zapas: mail.env tylko, gdy w sejfie nigdy nie było dostępu
    o tej nazwie (odwołany dostęp NIE wraca do mail.env — odwołanie ma być natychmiastowe).
    """
    ustawienia = ustawienia or wczytaj_ustawienia()
    if broker is None:
        broker = PrivilegeBroker(Sejf(pula, config.credentials_key_file), audyt)
    if klasyfikator is None and config.model_mode == "cli":
        brama = utworz_brame(replace(config, model_place="danaco-too/classifier"))
        klasyfikator = GateContentModel(brama) if brama else None
    if model_szkicow is None and config.model_mode == "cli":
        brama = utworz_brame(replace(config, model_place="danaco-too/drafter"))
        model_szkicow = GateDraftModel(brama) if brama else None

    async def jmap(nazwa: str) -> JmapClient:
        try:
            skrzynka = ustawienia.mailbox(nazwa)
        except KeyError as blad:
            raise ValueError(f"nieznana skrzynka: {nazwa}") from blad
        uzytkownik, haslo = skrzynka.user, skrzynka.password
        try:
            cred = await broker.wydaj("mail_app_password", nazwa, cel="mail.jmap", actor="system:mail")
            uzytkownik, haslo = cred.payload.get("user") or uzytkownik, cred.payload["password"]
        except ApiError as blad:
            if blad.code not in {"E_NOT_FOUND", "E_CREDENTIAL_KEY_UNAVAILABLE"}:
                raise  # w tym E_CREDENTIAL_REVOKED: odwołanego dostępu nie zastępujemy hasłem z mail.env
        return JmapClient(ustawienia.jmap_url, nazwa, uzytkownik, haslo, transport=jmap_transport)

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
        broker=broker,
    )
