# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/integrations/settings.py
# Responsibility:   Implements settings.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Konfiguracja integracji (poczta JMAP, CalDAV, autonomia odpowiedzi).

Źródła jak w rdzeniu: zmienne DANACO_TOO_* oraz pliki środowiskowe `DANACO_TOO_ENV_FILE` (environment.env)
i `DANACO_TOO_MAIL_ENV_FILE` (mail.env). Hasła aplikacji wyłącznie ze zmiennych — repr ich nie pokazuje.
Hasło skrzynki: DANACO_TOO_MAIL_PASSWORD_<NAZWA> (nazwa wielkimi literami, myślnik → podkreślenie), a w razie
braku wspólne DANACO_TOO_MAIL_PASSWORD. Konto: DANACO_TOO_MAIL_USER_<NAZWA> albo sama nazwa skrzynki.
"""

from __future__ import annotations

import json
import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

from ..config import load_env_file

DEFAULT_MAILBOXES = ("dnaharnowicz", "dnaharnowicz-com", "dnaharnowicz-nah")  # decyzja 6
ASSISTANT_LABEL = "Odpowiedź przygotował asystent Danaco Official"


def _key(name: str) -> str:
    return name.upper().replace("-", "_").replace(".", "_")


@dataclass(frozen=True)
class Mailbox:
    name: str
    user: str
    password: str = field(default="", repr=False)


@dataclass(frozen=True)
class IntegrationsConfig:
    jmap_url: str = "http://127.0.0.1:2580"
    mailboxes: tuple[Mailbox, ...] = ()
    mail_fetch_limit: int = 50
    caldav_url: str = ""
    caldav_user: str = ""
    caldav_password: str = field(default="", repr=False)
    assistant_label: str = ASSISTANT_LABEL
    min_confidence: float = 0.7
    own_domains: tuple[str, ...] = ("danaco-group.pl", "danaco.pl")
    known_senders: tuple[str, ...] = ()
    sync_interval_s: float = 300.0
    working_hours: tuple[int, int] = (9, 17)
    default_autonomy: int = 1

    def mailbox(self, name: str) -> Mailbox:
        for outbox in self.mailboxes:
            if outbox.name == name:
                return outbox
        raise KeyError(name)


def load_settings(env: Mapping[str, str] | None = None) -> IntegrationsConfig:
    env = os.environ if env is None else env
    source: dict[str, str] = {}
    for variable in ("DANACO_TOO_ENV_FILE", "DANACO_TOO_MAIL_ENV_FILE"):
        if env.get(variable) and Path(env[variable]).is_file():
            source.update(load_env_file(env[variable]))
    source.update({k: v for k, v in env.items() if k.startswith("DANACO_TOO_")})

    names = tuple(json.loads(source["DANACO_TOO_MAIL_MAILBOXES"])) if "DANACO_TOO_MAIL_MAILBOXES" in source else DEFAULT_MAILBOXES
    common = source.get("DANACO_TOO_MAIL_PASSWORD", "")
    mailboxes = tuple(
        Mailbox(
            n,
            source.get(f"DANACO_TOO_MAIL_USER_{_key(n)}", n),
            source.get(f"DANACO_TOO_MAIL_PASSWORD_{_key(n)}", common),
        )
        for n in names
    )

    def items(name: str, default: tuple[str, ...]) -> tuple[str, ...]:
        return tuple(json.loads(source[name])) if name in source else default

    def working_hours() -> tuple[int, int]:
        """working_hours = [początek, koniec]; 0 ≤ początek < koniec ≤ 24. Niepoprawne → domyślne (9, 17)."""
        raw = items("DANACO_TOO_WORKING_HOURS", (9, 17))
        try:
            start, end = int(raw[0]), int(raw[1])
        except (IndexError, TypeError, ValueError):
            return (9, 17)
        if not (0 <= start < end <= 24):
            return (9, 17)
        return (start, end)

    return IntegrationsConfig(
        jmap_url=source.get("DANACO_TOO_JMAP_URL", "http://127.0.0.1:2580").rstrip("/"),
        mailboxes=mailboxes,
        mail_fetch_limit=int(source.get("DANACO_TOO_MAIL_FETCH_LIMIT", "50")),
        caldav_url=source.get("DANACO_TOO_CALDAV_URL", ""),
        caldav_user=source.get("DANACO_TOO_CALDAV_USER", ""),
        caldav_password=source.get("DANACO_TOO_CALDAV_PASSWORD", ""),
        min_confidence=float(source.get("DANACO_TOO_MIN_CONFIDENCE", "0.7")),
        own_domains=tuple(d.lower() for d in items("DANACO_TOO_OWN_DOMAINS", ("danaco-group.pl", "danaco.pl"))),
        known_senders=tuple(s.lower() for s in items("DANACO_TOO_KNOWN_SENDERS", ())),
        sync_interval_s=float(source.get("DANACO_TOO_INTEGRATIONS_SYNC_INTERVAL_S", "300")),
        working_hours=working_hours(),
        default_autonomy=int(source.get("DANACO_TOO_DEFAULT_AUTONOMY", "1")),
    )

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
