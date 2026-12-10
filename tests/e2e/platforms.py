# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/e2e/platforms.py
# Responsibility:   Implements platforms.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Platformy scenariuszy odbioru: rdzeń w procesie (zawsze), emulator Androida, maszyna `windows`, rozszerzenie.

Część „rdzeniowa” każdego scenariusza działa zawsze na aplikacji rdzenia z mock-model i mock-agentami (to, co rdzeń gwarantuje
niezależnie od klienta). Część „urządzeniowa” to szkielet z mockiem: `DevicePlatform.require()` pomija test z powodem, dopóki
odpowiedni klient nie jest dostępny; włącza się zmienną `DANACO_TOO_E2E_<PLATFORM>=1` (ANDROID, WINDOWS, EXTENSION)
oraz podmianą implementacji `ADAPTERS[...]` przez klienta. Gdy zmienna jest ustawiona na 1, a adaptera nie ma,
`require()` kończy test porażką (AssertionError), a nie pominięciem — kontrola wydania (`tools/ladder.sh release`, `DANACO_TOO_LADDER_<PLATFORM>=1`)
dodatkowo liczy pominięte testy w junit i traktuje je jako błąd (docs/runbooks/tests.md).
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path
from typing import Any, Protocol

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools"))
from config import platform_enabled


class DeviceAdapter(Protocol):
    """Co scenariusze urządzeniowe oczekują od klienta (implementują klienty)."""

    name: str

    def install(self, artifact: str) -> None: ...
    def run(self) -> None: ...
    def register(self, code: str) -> dict[str, Any]: ...
    def send_text(self, text: str) -> None: ...
    def screen(self, name: str) -> bytes: ...
    def ui_tree(self) -> list[dict[str, Any]]: ...
    def events(self) -> list[dict[str, Any]]: ...


class DevicePlatform:
    """Mock platformy: do czasu scalenia klienta każdy scenariusz urządzeniowy jest pomijany z opisem, co go włączy."""

    def __init__(self, name: str, variable: str, phase: str, tool: str) -> None:
        self.name = name
        self.variable = variable
        self.phase = phase
        self.tool = tool
        self.adapter: DeviceAdapter | None = None

    def require(self, scenario: str, step: str) -> DeviceAdapter:
        if not platform_enabled(self.variable):
            raise unittest.SkipTest(f"{scenario} ({step}): wymaga platformy {self.name} — włącza się po udostępnieniu {self.phase}, "
                                    f"{self.variable}=1, narzędzie: {self.tool}")  # fmt: skip
        if self.adapter is None:
            # Jawne włączenie platformy bez adaptera to porażka, nie pominięcie: inaczej zestaw „przechodzi” bez uruchomienia klienta (ustalenie „E2E platform przechodzą pozornie (brak adaptera)”).
            raise AssertionError(f"{scenario}: {self.variable}=1, ale adapter platformy {self.name} nie jest zarejestrowany ({self.phase})")
        return self.adapter

    def not_automated(self, scenario: str, step: str, reason: str) -> None:
        """Metoda pomija scenariusz bez automatyzacji z powodem; zarejestrowany adapter nie może sprawić, że szkielet przejdzie pozornie."""
        self.require(scenario, step)
        raise unittest.SkipTest(f"{scenario} ({step}): brak automatyzacji na platformie {self.name} — {reason}")


ANDROID = DevicePlatform("Android (emulator `android` API 35 / telefon)", "DANACO_TOO_E2E_ANDROID", "klienta Android", "android-emulator, maestro")
WINDOWS = DevicePlatform("Windows (maszyna `windows`)", "DANACO_TOO_E2E_WINDOWS", "klienta Windows", "maszyna-windows, tauri-driver")
EXTENSION = DevicePlatform("rozszerzenie przeglądarki (Playwright --load-extension)", "DANACO_TOO_E2E_EXTENSION", "rozszerzenia", "playwright")

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
