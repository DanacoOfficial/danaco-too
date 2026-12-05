# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/wiring.py
# Responsibility:   Implements wiring.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Złożenie integracji z usług rdzenia (pula, kolejka, audyt, centrum zdarzeń) i ustawień."""

from __future__ import annotations

from dataclasses import dataclass, replace

import asyncpg
import httpx

from ..audit import AuditLog
from ..config import Config
from ..credential_store import Vault
from ..errors import ApiError
from ..modelgate import create_gate
from ..privilege_broker import PrivilegeBroker
from ..queue import JobQueue
from .agenda import CalendarService
from .caldav import CalDavClient
from .classifier import ContentModel, GateContentModel
from .context import ContextService
from .jmap import JmapClient
from .mail import DraftModel, GateDraftModel, MailService
from .notify import RelayNotifications
from .phone import PhoneEventService
from .settings import IntegrationsConfig, settings_from_config


@dataclass
class Integrations:
    settings: IntegrationsConfig
    mail: MailService
    calendar: CalendarService
    context: ContextService
    phone: PhoneEventService
    relay: RelayNotifications | None
    broker: PrivilegeBroker | None = None


def build_integrations(
    pool: asyncpg.Pool, queue: JobQueue, audit: AuditLog, config: Config, hub=None, *,
    settings: IntegrationsConfig | None = None, jmap_transport: httpx.AsyncBaseTransport | None = None,
    caldav_transport: httpx.AsyncBaseTransport | None = None, classifier: ContentModel | None = None,
    model_drafts: DraftModel | None = None, zone: str = "Europe/Warsaw", broker: PrivilegeBroker | None = None,
) -> Integrations:  # fmt: skip
    """Buduje integracje; transporty i modele można podmienić (mocki w testach).

    Hasła skrzynek pochodzą z magazynu poświadczeń „Dostępy” (broker); zapas: mail.env tylko, gdy w magazynie poświadczeń nigdy nie było dostępu
    o tej nazwie (odwołany dostęp NIE wraca do mail.env — odwołanie ma być natychmiastowe).
    """
    settings = settings or settings_from_config(config)
    if broker is None:
        broker = PrivilegeBroker(
            Vault(pool, config.credentials_key_file), audit, default_timeout_s=config.broker_timeout_s, fallback_path=config.fallback_path
        )
    if classifier is None and config.model_mode == "cli":
        gate = create_gate(replace(config, model_place="danaco-too/classifier"))
        classifier = GateContentModel(gate) if gate else None
    if model_drafts is None and config.model_mode == "cli":
        gate = create_gate(replace(config, model_place="danaco-too/drafter"))
        model_drafts = GateDraftModel(gate) if gate else None

    async def jmap(name: str) -> JmapClient:
        try:
            outbox = settings.mailbox(name)
        except KeyError as error:
            raise ValueError(f"nieznana skrzynka: {name}") from error
        user, password = outbox.user, outbox.password
        try:
            cred = await broker.issue("mail_app_password", name, target="mail.jmap", actor="system:mail")
            user, password = cred.payload.get("user") or user, cred.payload["password"]
        except ApiError as error:
            if error.code not in {"E_NOT_FOUND", "E_CREDENTIAL_KEY_UNAVAILABLE"}:
                raise  # W tym E_CREDENTIAL_REVOKED: odwołanego dostępu nie zastępujemy hasłem z mail.env.
        return JmapClient(settings.jmap_url, name, user, password, transport=jmap_transport)

    caldav = (
        CalDavClient(settings.caldav_url, settings.caldav_user, settings.caldav_password, zone=zone, transport=caldav_transport)
        if settings.caldav_url else None
    )  # fmt: skip
    return Integrations(
        settings=settings,
        mail=MailService(pool, queue, audit, settings, jmap, classifier=classifier, model_drafts=model_drafts),
        calendar=CalendarService(pool, settings, caldav, zone),
        context=ContextService(pool),
        phone=PhoneEventService(pool, settings, classifier),
        relay=RelayNotifications(pool, hub) if hub is not None else None,
        broker=broker,
    )

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
