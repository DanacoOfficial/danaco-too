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

from ..config import wczytaj_plik_env

SKRZYNKI_DOMYSLNE = ("dnaharnowicz", "dnaharnowicz-com", "dnaharnowicz-nah")  # decyzja 6
ETYKIETA_ASYSTENTA = "Odpowiedź przygotował asystent Danaco Official"


def _klucz(nazwa: str) -> str:
    return nazwa.upper().replace("-", "_").replace(".", "_")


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
    assistant_label: str = ETYKIETA_ASYSTENTA
    delay_level2_s: int = 300  # okno „cofnij” przed wysyłką na poziomie 2
    delay_level3_s: int = 60
    min_confidence: float = 0.7
    own_domains: tuple[str, ...] = ("danaco-group.pl", "danaco.pl")
    known_senders: tuple[str, ...] = ()
    sync_interval_s: float = 300.0
    working_hours: tuple[int, int] = (9, 17)
    default_autonomy: int = 1

    def mailbox(self, nazwa: str) -> Mailbox:
        for skrzynka in self.mailboxes:
            if skrzynka.name == nazwa:
                return skrzynka
        raise KeyError(nazwa)


def wczytaj_ustawienia(env: Mapping[str, str] | None = None) -> IntegrationsConfig:
    env = os.environ if env is None else env
    zrodlo: dict[str, str] = {}
    for zmienna in ("DANACO_TOO_ENV_FILE", "DANACO_TOO_MAIL_ENV_FILE"):
        if env.get(zmienna) and Path(env[zmienna]).is_file():
            zrodlo.update(wczytaj_plik_env(env[zmienna]))
    zrodlo.update({k: v for k, v in env.items() if k.startswith("DANACO_TOO_")})

    nazwy = tuple(json.loads(zrodlo["DANACO_TOO_MAIL_MAILBOXES"])) if "DANACO_TOO_MAIL_MAILBOXES" in zrodlo else SKRZYNKI_DOMYSLNE
    wspolne = zrodlo.get("DANACO_TOO_MAIL_PASSWORD", "")
    skrzynki = tuple(
        Mailbox(
            n,
            zrodlo.get(f"DANACO_TOO_MAIL_USER_{_klucz(n)}", n),
            zrodlo.get(f"DANACO_TOO_MAIL_PASSWORD_{_klucz(n)}", wspolne),
        )
        for n in nazwy
    )

    def lista(nazwa: str, domyslnie: tuple[str, ...]) -> tuple[str, ...]:
        return tuple(json.loads(zrodlo[nazwa])) if nazwa in zrodlo else domyslnie

    def godziny_pracy() -> tuple[int, int]:
        """working_hours = [początek, koniec]; 0 ≤ początek < koniec ≤ 24. Niepoprawne → domyślne (9, 17)."""
        surowe = lista("DANACO_TOO_WORKING_HOURS", (9, 17))
        try:
            poczatek, koniec = int(surowe[0]), int(surowe[1])
        except (IndexError, TypeError, ValueError):
            return (9, 17)
        if not (0 <= poczatek < koniec <= 24):
            return (9, 17)
        return (poczatek, koniec)

    return IntegrationsConfig(
        jmap_url=zrodlo.get("DANACO_TOO_JMAP_URL", "http://127.0.0.1:2580").rstrip("/"),
        mailboxes=skrzynki,
        mail_fetch_limit=int(zrodlo.get("DANACO_TOO_MAIL_FETCH_LIMIT", "50")),
        caldav_url=zrodlo.get("DANACO_TOO_CALDAV_URL", ""),
        caldav_user=zrodlo.get("DANACO_TOO_CALDAV_USER", ""),
        caldav_password=zrodlo.get("DANACO_TOO_CALDAV_PASSWORD", ""),
        delay_level2_s=int(zrodlo.get("DANACO_TOO_REPLY_DELAY_LEVEL2_S", "300")),
        delay_level3_s=int(zrodlo.get("DANACO_TOO_REPLY_DELAY_LEVEL3_S", "60")),
        min_confidence=float(zrodlo.get("DANACO_TOO_MIN_CONFIDENCE", "0.7")),
        own_domains=tuple(d.lower() for d in lista("DANACO_TOO_OWN_DOMAINS", ("danaco-group.pl", "danaco.pl"))),
        known_senders=tuple(s.lower() for s in lista("DANACO_TOO_KNOWN_SENDERS", ())),
        sync_interval_s=float(zrodlo.get("DANACO_TOO_INTEGRATIONS_SYNC_INTERVAL_S", "300")),
        working_hours=godziny_pracy(),
        default_autonomy=int(zrodlo.get("DANACO_TOO_DEFAULT_AUTONOMY", "1")),
    )
