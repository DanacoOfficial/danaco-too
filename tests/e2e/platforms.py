# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Platformy scenariuszy odbioru S01–S15: rdzeń w procesie (zawsze), emulator Androida, maszyna `windows`, rozszerzenie.

Część „rdzeniowa” każdego scenariusza działa zawsze na aplikacji rdzenia z mock-model i mock-agentami (to, co rdzeń gwarantuje
niezależnie od klienta). Część „urządzeniowa” to szkielet z atrapą: `PlatformaUrzadzenia.wymagaj()` pomija test z powodem, dopóki
odpowiedni klient nie jest dostępny; włącza się zmienną `DANACO_TOO_E2E_<PLATFORMA>=1` (ANDROID, WINDOWS, EXTENSION)
oraz podmianą implementacji `ADAPTERY[...]` przez klienta. Gdy zmienna jest ustawiona na 1, a adaptera nie ma,
`wymagaj()` kończy test porażką (AssertionError), a nie pominięciem — bramka wydania (`tools/ladder.sh release`, `LADDER_<PLATFORMA>=1`)
dodatkowo liczy pominięte testy w junit i traktuje je jako błąd (tests/e2e/README.md).
"""

from __future__ import annotations

import os
import unittest
from typing import Any, Protocol


class AdapterDevices(Protocol):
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
    """Atrapa platformy: do czasu scalenia klienta każdy scenariusz urządzeniowy jest pomijany z opisem, co go włączy."""

    def __init__(self, name: str, variable: str, phase: str, tool: str) -> None:
        self.name = name
        self.variable = variable
        self.phase = phase
        self.tool = tool
        self.adapter: AdapterDevices | None = None

    def require(self, scenario: str, step: str) -> AdapterDevices:
        if os.environ.get(self.variable) != "1":
            raise unittest.SkipTest(f"{scenario} ({step}): wymaga platformy {self.name} — włącza się po udostępnieniu {self.phase}, "
                                    f"{self.variable}=1, narzędzie: {self.tool}")  # fmt: skip
        if self.adapter is None:
            # Jawne włączenie platformy bez adaptera to porażka, nie pominięcie: inaczej zestaw „przechodzi” bez uruchomienia klienta (ustalenie „E2E platform przechodzą pozornie (brak adaptera)”).
            raise AssertionError(f"{scenario}: {self.variable}=1, ale adapter platformy {self.name} nie jest zarejestrowany ({self.phase})")
        return self.adapter


ANDROID = DevicePlatform("Android (emulator `android` API 35 / telefon)", "DANACO_TOO_E2E_ANDROID", "klienta Android", "android-emulator, maestro")
WINDOWS = DevicePlatform("Windows (maszyna `windows`)", "DANACO_TOO_E2E_WINDOWS", "klienta Windows", "maszyna-windows, tauri-driver")
EXTENSION = DevicePlatform("rozszerzenie przeglądarki (Playwright --load-extension)", "DANACO_TOO_E2E_EXTENSION", "rozszerzenia", "playwright")
