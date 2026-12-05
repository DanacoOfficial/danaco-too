# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/settings.py
# Responsibility:   Builds the settings of the mail, calendar and phone integrations from the validated core configuration.
# Dependencies:     services/core/src/danaco_too/config.py
# Author:           Danaco Official
# Version:          2.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Konfiguracja integracji (poczta JMAP, CalDAV, autonomia odpowiedzi).

Wartości pochodzą z Config (config.py jest jedynym modułem czytającym środowisko): opcje DANACO_TOO_JMAP_URL, DANACO_TOO_MAIL_*,
DANACO_TOO_CALDAV_*, DANACO_TOO_OWN_DOMAINS i pozostałe z .env.example. Hasła aplikacji nie trafiają do repr.
Hasło skrzynki: DANACO_TOO_MAIL_PASSWORD_<NAZWA> (nazwa wielkimi literami, myślnik, następnie podkreślenie), a w razie
braku wspólne DANACO_TOO_MAIL_PASSWORD. Konto: DANACO_TOO_MAIL_USER_<NAZWA> albo sama nazwa skrzynki.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field

from ..config import DEFAULTS, Config, load_config, mailbox_password, mailbox_user

ASSISTANT_LABEL = "Odpowiedź przygotował asystent Danaco Official"


@dataclass(frozen=True)
class Mailbox:
    name: str
    user: str
    password: str = field(default="", repr=False)


@dataclass(frozen=True)
class IntegrationsConfig:
    jmap_url: str = DEFAULTS.jmap_url
    mailboxes: tuple[Mailbox, ...] = ()
    mail_fetch_limit: int = DEFAULTS.mail_fetch_limit
    caldav_url: str = DEFAULTS.caldav_url
    caldav_user: str = DEFAULTS.caldav_user
    caldav_password: str = field(default=DEFAULTS.caldav_password, repr=False)
    assistant_label: str = ASSISTANT_LABEL
    min_confidence: float = DEFAULTS.min_confidence
    own_domains: tuple[str, ...] = tuple(DEFAULTS.own_domains)
    known_senders: tuple[str, ...] = tuple(DEFAULTS.known_senders)
    sync_interval_s: float = DEFAULTS.integrations_sync_interval_s
    working_hours: tuple[int, int] = (DEFAULTS.working_hours[0], DEFAULTS.working_hours[1])
    default_autonomy: int = DEFAULTS.default_autonomy

    def mailbox(self, name: str) -> Mailbox:
        for outbox in self.mailboxes:
            if outbox.name == name:
                return outbox
        raise KeyError(name)


def settings_from_config(configuration: Config) -> IntegrationsConfig:
    """Funkcja buduje ustawienia integracji z już zwalidowanej konfiguracji rdzenia."""
    return IntegrationsConfig(
        jmap_url=configuration.jmap_url.rstrip("/"),
        mailboxes=tuple(
            Mailbox(name, mailbox_user(configuration, name), mailbox_password(configuration, name))
            for name in configuration.mail_mailboxes
        ),
        mail_fetch_limit=configuration.mail_fetch_limit,
        caldav_url=configuration.caldav_url,
        caldav_user=configuration.caldav_user,
        caldav_password=configuration.caldav_password,
        min_confidence=configuration.min_confidence,
        own_domains=tuple(d.lower() for d in configuration.own_domains),
        known_senders=tuple(s.lower() for s in configuration.known_senders),
        sync_interval_s=configuration.integrations_sync_interval_s,
        working_hours=(configuration.working_hours[0], configuration.working_hours[1]),
        default_autonomy=configuration.default_autonomy,
    )


def load_settings(env: Mapping[str, str] | None = None) -> IntegrationsConfig:
    """Wczytuje konfigurację rdzenia i buduje z niej ustawienia integracji (zła wartość kończy się ConfigError)."""
    return settings_from_config(load_config(env))

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
