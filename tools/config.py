# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/config.py
# Responsibility:   Reads the process environment for the Python tools and tests and validates the values.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Konfiguracja narzędzi i testów w Pythonie: jedyny moduł czytający środowisko poza rdzeniem.

Zmienne mają postać DANACO_TOO_<NAZWA> i są opisane w `.env.example`. Moduł działa na bibliotece standardowej. Zła wartość kończy się
błędem `ConfigurationError` z nazwą zmiennej (bez wartości). Zmienne systemowe czyta wyłącznie `system_environment`.
Tę samą konfigurację dla skryptów powłoki ustala `tools/config.sh`.
"""

from __future__ import annotations

import os
from pathlib import Path

SYSTEM_VARIABLES = ("PATH", "HOME", "USER", "LANG", "LC_ALL", "TMPDIR")
DEFAULT_PG_PORT = 5432
DEFAULT_PG_USER = "admin"
PROBE_REQUEST_TIMEOUT_S = 30
LOOPBACK_ADDRESS = "127.0.0.1"  # To jest adres nasłuchu serwerów próbnych i klastra próbnego.


class ConfigurationError(ValueError):
    """Zła wartość zmiennej środowiska narzędzi; komunikat wskazuje zmienną, nie jej wartość."""


def system_environment(names: tuple[str, ...] = SYSTEM_VARIABLES) -> dict[str, str]:
    """Zmienne systemowe procesu przekazywane podprocesom; brakujące są pomijane."""
    return {name: os.environ[name] for name in names if name in os.environ}


def _flag(variable: str) -> bool:
    value = os.environ.get(variable, "0")
    if value not in {"0", "1"}:
        raise ConfigurationError(f"{variable}: oczekiwano 0 albo 1")
    return value == "1"


def _port(variable: str, default: int) -> int:
    try:
        value = int(os.environ.get(variable, str(default)))
    except ValueError as error:
        raise ConfigurationError(f"{variable}: oczekiwano liczby całkowitej") from error
    if not 1 <= value <= 65535:
        raise ConfigurationError(f"{variable}: port w zakresie 1–65535")
    return value


def database_for_tests() -> tuple[str, int, str]:
    """Funkcja zwraca gniazdo, port i rolę klastra próbnego PostgreSQL (`tools/test-cluster.sh`); pusty host oznacza brak klastra."""
    return (
        os.environ.get("DANACO_TOO_TEST_PG_HOST", ""),
        _port("DANACO_TOO_TEST_PG_PORT", DEFAULT_PG_PORT),
        os.environ.get("DANACO_TOO_TEST_PG_USER", DEFAULT_PG_USER),
    )


def loopback_url(port: int) -> str:
    """Funkcja zwraca adres HTTP serwera próbnego nasłuchującego na adresie pętli zwrotnej."""
    return f"http://{LOOPBACK_ADDRESS}:{port}"


def apps_directory(default: Path) -> Path:
    """Funkcja zwraca katalog klientów (DANACO_TOO_APPS); bez zmiennej jest to katalog `apps/` repozytorium."""
    value = os.environ.get("DANACO_TOO_APPS", "")
    return Path(value) if value else default


def artifact_directories() -> list[Path]:
    """Funkcja zwraca rozpakowane artefakty klientów (DANACO_TOO_ARTIFACTS, katalogi rozdzielone dwukropkiem)."""
    return [Path(p) for p in os.environ.get("DANACO_TOO_ARTIFACTS", "").split(":") if p]


def release_gate() -> bool:
    """DANACO_TOO_LADDER_RELEASE=1: brak narzędzia w testach jest błędem, a nie pominięciem."""
    return _flag("DANACO_TOO_LADDER_RELEASE")


def platform_enabled(variable: str) -> bool:
    """Czy scenariusze platformy urządzeniowej są włączone (DANACO_TOO_E2E_ANDROID, _WINDOWS, _EXTENSION = 1)."""
    return _flag(variable)

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
