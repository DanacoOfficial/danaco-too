# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Adapter agentów w tle: start, stop, wiadomość i stan przez moduł `agenci_w_tle`.

Interfejs `AgentAdapter` pozwala podmienić implementację (mock w testach). `BackgroundAgentsAdapter` importuje
moduł `agenci_w_tle.py` ze wskazanego katalogu dopiero przy pierwszym wywołaniu i sprawdza wersję interfejsu
(obecność funkcji). Wywołanie wymaga konta rdzenia dopisanego do `agenci.json` — prawdziwa droga jest „do dowodu”.

Jedna lista parametrów uruchomienia wg części A §A4.13: role, effort, max_turns, budget_usd, write_scope, worktree.
Parametry, których funkcja `uruchom` jeszcze nie przyjmuje, są pomijane i zgłaszane w `ignoredParams`.
"""

from __future__ import annotations

import asyncio
import importlib.util
import inspect
import sys
from pathlib import Path
from types import ModuleType
from typing import Any, Protocol

from .config import Config
from .errors import ApiError

PARAMETRY_ZESPOLU = ("role", "effort", "max_turns", "budget_usd", "write_scope", "worktree")
FUNKCJE_INTERFEJSU = ("uruchom", "wynik", "wiadomosc", "zatrzymaj", "agenci_sesji")
STANY_PRACY = ("uruchamianie", "pracuje", "gotowy")  # stany „aktywne” w agenci_w_tle (do liczenia limitu)


class AgentAdapter(Protocol):
    async def start(
        self, session: str, agent_type: str, task: str, *, description: str = "", model: str = "",
        params: dict[str, Any] | None = None,
    ) -> dict[str, Any]: ...  # fmt: skip

    async def result(self, session: str, number: int) -> dict[str, Any]: ...

    async def message(self, session: str, number: int, text: str, sender: str = "Danaco Too") -> dict[str, Any]: ...

    async def stop(self, session: str, number: int) -> dict[str, Any]: ...

    async def active_count(self, session: str) -> int: ...

    async def list(self, session: str) -> list[dict[str, Any]]: ...


def opis_agenta(dane: dict[str, Any], session: str, ignored: list[str] | None = None) -> dict[str, Any]:
    """Normalizuje stan agenta z `agenci_w_tle` (klucze polskie) do AgentInfo."""
    wynik: dict[str, Any] = {
        "sessionId": str(dane.get("sesja") or session),
        "number": int(dane.get("nr") or 0),
        "state": str(dane.get("stan") or "unknown"),
        "agentType": dane.get("typ"),
        "costUsd": dane.get("koszt_usd"),
    }
    if ignored:
        wynik["ignoredParams"] = ignored
    return {k: v for k, v in wynik.items() if v is not None}


class BackgroundAgentsAdapter:
    def __init__(self, konfiguracja: Config) -> None:
        self.konfiguracja = konfiguracja
        self._modul: ModuleType | None = None

    def _zaladuj(self) -> ModuleType:
        if self._modul is not None:
            return self._modul
        plik = Path(self.konfiguracja.agents_module_dir) / "agenci_w_tle.py"
        if not plik.is_file():
            raise ApiError("E_AGENT_UNAVAILABLE", "Moduł agentów w tle nie jest dostępny na tym serwerze.")
        katalog = str(plik.parent)
        if katalog not in sys.path:
            sys.path.insert(0, katalog)  # moduł importuje pomocnicze moduły z własnego katalogu
        spec = importlib.util.spec_from_file_location("agenci_w_tle", plik)
        if spec is None or spec.loader is None:
            raise ApiError("E_AGENT_UNAVAILABLE", "Nie można załadować modułu agentów w tle.")
        modul = importlib.util.module_from_spec(spec)
        try:
            spec.loader.exec_module(modul)
        except Exception as blad:  # błąd importu cudzego modułu nie może zatrzymać rdzenia
            raise ApiError("E_AGENT_UNAVAILABLE", "Moduł agentów w tle nie zaimportował się poprawnie.") from blad
        brakujace = [f for f in FUNKCJE_INTERFEJSU if not callable(getattr(modul, f, None))]
        if brakujace:
            raise ApiError(
                "E_AGENT_UNAVAILABLE", f"Interfejs agentów w tle jest niezgodny (brak funkcji: {', '.join(brakujace)})."
            )
        self._modul = modul
        return modul

    @staticmethod
    def _wywolaj(funkcja: Any, *args: Any, **kwargs: Any) -> Any:
        try:
            return funkcja(*args, **kwargs)
        except ApiError:
            raise
        except Exception as blad:  # BladAgenta i błędy odczytu stanu → jedna klasa błędu API
            komunikat = str(blad)[:200] if blad.__class__.__name__ == "BladAgenta" else "Agent w tle zgłosił błąd."
            raise ApiError("E_AGENT_UNAVAILABLE", komunikat) from blad

    async def start(
        self, session: str, agent_type: str, task: str, *, description: str = "", model: str = "",
        params: dict[str, Any] | None = None,
    ) -> dict[str, Any]:  # fmt: skip
        modul = self._zaladuj()
        przyjmowane = set(inspect.signature(modul.uruchom).parameters)
        dodatkowe = {k: v for k, v in (params or {}).items() if k in PARAMETRY_ZESPOLU and v is not None}
        przekazane = {k: v for k, v in dodatkowe.items() if k in przyjmowane}
        pominiete = sorted(set(dodatkowe) - set(przekazane))
        dane = await asyncio.to_thread(
            self._wywolaj, modul.uruchom, session, agent_type, task, description, model, **przekazane
        )
        return opis_agenta(dane, session, pominiete)

    async def result(self, session: str, number: int) -> dict[str, Any]:
        modul = self._zaladuj()
        return opis_agenta(await asyncio.to_thread(self._wywolaj, modul.wynik, session, number, 0), session)

    async def message(self, session: str, number: int, text: str, sender: str = "Danaco Too") -> dict[str, Any]:
        modul = self._zaladuj()
        dane = await asyncio.to_thread(self._wywolaj, modul.wiadomosc, session, number, text, sender)
        return opis_agenta(dane, session)

    async def stop(self, session: str, number: int) -> dict[str, Any]:
        modul = self._zaladuj()
        return opis_agenta(await asyncio.to_thread(self._wywolaj, modul.zatrzymaj, session, number), session)

    async def list(self, session: str) -> list[dict[str, Any]]:
        modul = self._zaladuj()
        agenci = await asyncio.to_thread(self._wywolaj, modul.agenci_sesji, session)
        return [opis_agenta(a, session) for a in agenci]

    async def active_count(self, session: str) -> int:
        modul = self._zaladuj()
        agenci = await asyncio.to_thread(self._wywolaj, modul.agenci_sesji, session)
        return sum(1 for a in agenci if a.get("stan") in STANY_PRACY)


def utworz_adapter_agentow(konfiguracja: Config) -> AgentAdapter | None:
    return BackgroundAgentsAdapter(konfiguracja) if konfiguracja.agents_mode == "background" else None
