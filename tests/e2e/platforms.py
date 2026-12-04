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


class AdapterUrzadzenia(Protocol):
    """Co scenariusze urządzeniowe oczekują od klienta (implementują klienty)."""

    nazwa: str

    def zainstaluj(self, artefakt: str) -> None: ...
    def uruchom(self) -> None: ...
    def zarejestruj(self, kod: str) -> dict[str, Any]: ...
    def wyslij_tekst(self, tekst: str) -> None: ...
    def ekran(self, nazwa: str) -> bytes: ...
    def drzewo_ui(self) -> list[dict[str, Any]]: ...
    def zdarzenia(self) -> list[dict[str, Any]]: ...


class PlatformaUrzadzenia:
    """Atrapa platformy: do czasu scalenia klienta każdy scenariusz urządzeniowy jest pomijany z opisem, co go włączy."""

    def __init__(self, nazwa: str, zmienna: str, faza: str, narzedzie: str) -> None:
        self.nazwa = nazwa
        self.zmienna = zmienna
        self.faza = faza
        self.narzedzie = narzedzie
        self.adapter: AdapterUrzadzenia | None = None

    def wymagaj(self, scenariusz: str, krok: str) -> AdapterUrzadzenia:
        if os.environ.get(self.zmienna) != "1":
            raise unittest.SkipTest(f"{scenariusz} ({krok}): wymaga platformy {self.nazwa} — włącza się po udostępnieniu {self.faza}, "
                                    f"{self.zmienna}=1, narzędzie: {self.narzedzie}")  # fmt: skip
        if self.adapter is None:
            # Jawne włączenie platformy bez adaptera to porażka, nie pominięcie: inaczej zestaw „przechodzi” bez uruchomienia klienta (ustalenie „E2E platform przechodzą pozornie (brak adaptera)”).
            raise AssertionError(f"{scenariusz}: {self.zmienna}=1, ale adapter platformy {self.nazwa} nie jest zarejestrowany ({self.faza})")
        return self.adapter


ANDROID = PlatformaUrzadzenia("Android (emulator `android` API 35 / telefon)", "DANACO_TOO_E2E_ANDROID", "klienta Android", "android-emulator, maestro")
WINDOWS = PlatformaUrzadzenia("Windows (maszyna `windows`)", "DANACO_TOO_E2E_WINDOWS", "klienta Windows", "maszyna-windows, tauri-driver")
EXTENSION = PlatformaUrzadzenia("rozszerzenie przeglądarki (Playwright --load-extension)", "DANACO_TOO_E2E_EXTENSION", "rozszerzenia", "playwright")
