"""Konfiguracja rdzenia: wartości domyślne ← plik JSON (DANACO_TOO_CONFIG) ← zmienne środowiska."""

from __future__ import annotations

import json
import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

DOMYSLNY_HOST = "127.0.0.1"
DOMYSLNY_PORT = 18481


@dataclass(frozen=True)
class Config:
    host: str = DOMYSLNY_HOST
    port: int = DOMYSLNY_PORT
    log_level: str = "INFO"


def wczytaj_konfiguracje(env: Mapping[str, str] | None = None) -> Config:
    """Buduje konfigurację. Plik wskazuje DANACO_TOO_CONFIG (JSON z kluczami host, port, log_level)."""
    env = os.environ if env is None else env
    wartosci: dict[str, object] = {}

    sciezka = env.get("DANACO_TOO_CONFIG")
    if sciezka:
        wartosci.update(json.loads(Path(sciezka).read_text(encoding="utf-8")))

    if "DANACO_TOO_HOST" in env:
        wartosci["host"] = env["DANACO_TOO_HOST"]
    if "DANACO_TOO_PORT" in env:
        wartosci["port"] = env["DANACO_TOO_PORT"]
    if "DANACO_TOO_LOG_LEVEL" in env:
        wartosci["log_level"] = env["DANACO_TOO_LOG_LEVEL"]

    return Config(
        host=str(wartosci.get("host", DOMYSLNY_HOST)),
        port=int(wartosci.get("port", DOMYSLNY_PORT)),
        log_level=str(wartosci.get("log_level", "INFO")).upper(),
    )
