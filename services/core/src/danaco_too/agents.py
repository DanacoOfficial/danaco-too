# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/agents.py
# Responsibility:   Implements agents.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Adapter agentów w tle: start, stop, wiadomość i stan przez moduł `agenci_w_tle`.

Interfejs `AgentAdapter` pozwala podmienić implementację (mock w testach). `BackgroundAgentsAdapter` importuje
moduł `agenci_w_tle.py` ze wskazanego katalogu dopiero przy pierwszym wywołaniu i sprawdza wersję interfejsu
(obecność funkcji). Wywołanie wymaga konta rdzenia dopisanego do `agenci.json` — prawdziwa droga jest „do dowodu”.

Jedna lista parametrów uruchomienia według części A §A4.13: role, effort, max_turns, budget_usd, write_scope, worktree.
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

TEAM_PARAMS = ("role", "effort", "max_turns", "budget_usd", "write_scope", "worktree")
INTERFACE_FEATURES = ("uruchom", "wynik", "wiadomosc", "zatrzymaj", "agenci_sesji")
WORK_STATES = ("uruchamianie", "pracuje", "gotowy")  # Stany „aktywne” w agenci_w_tle służą do liczenia limitu.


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


def agent_description(data: dict[str, Any], session: str, ignored: list[str] | None = None) -> dict[str, Any]:
    """Normalizuje stan agenta z `agenci_w_tle` (klucze polskie) do AgentInfo."""
    result: dict[str, Any] = {
        "sessionId": str(data.get("sesja") or session),
        "number": int(data.get("nr") or 0),
        "state": str(data.get("stan") or "unknown"),
        "agentType": data.get("typ"),
        "costUsd": data.get("koszt_usd"),
    }
    if ignored:
        result["ignoredParams"] = ignored
    return {k: v for k, v in result.items() if v is not None}


class BackgroundAgentsAdapter:
    def __init__(self, configuration: Config) -> None:
        self.configuration = configuration
        self._module: ModuleType | None = None

    def _load(self) -> ModuleType:
        if self._module is not None:
            return self._module
        file = Path(self.configuration.agents_module_dir) / "agenci_w_tle.py"
        if not file.is_file():
            raise ApiError("E_AGENT_UNAVAILABLE", "Moduł agentów w tle nie jest dostępny na tym serwerze.")
        directory = str(file.parent)
        if directory not in sys.path:
            sys.path.insert(0, directory)  # Moduł importuje pomocnicze moduły z własnego katalogu.
        spec = importlib.util.spec_from_file_location("agenci_w_tle", file)
        if spec is None or spec.loader is None:
            raise ApiError("E_AGENT_UNAVAILABLE", "Nie można załadować modułu agentów w tle.")
        module = importlib.util.module_from_spec(spec)
        try:
            spec.loader.exec_module(module)
        except Exception as error:  # Błąd importu cudzego modułu nie może zatrzymać rdzenia.
            raise ApiError("E_AGENT_UNAVAILABLE", "Moduł agentów w tle nie zaimportował się poprawnie.") from error
        missing = [f for f in INTERFACE_FEATURES if not callable(getattr(module, f, None))]
        if missing:
            raise ApiError(
                "E_AGENT_UNAVAILABLE", f"Interfejs agentów w tle jest niezgodny (brak funkcji: {', '.join(missing)})."
            )
        self._module = module
        return module

    @staticmethod
    def _call(fn: Any, *args: Any, **kwargs: Any) -> Any:
        try:
            return fn(*args, **kwargs)
        except ApiError:
            raise
        except Exception as error:  # BladAgenta i błędy odczytu stanu, następnie jedna klasa błędu API.
            message = str(error)[:200] if error.__class__.__name__ == "BladAgenta" else "Agent w tle zgłosił błąd."
            raise ApiError("E_AGENT_UNAVAILABLE", message) from error

    async def start(
        self, session: str, agent_type: str, task: str, *, description: str = "", model: str = "",
        params: dict[str, Any] | None = None,
    ) -> dict[str, Any]:  # fmt: skip
        module = self._load()
        accepted = set(inspect.signature(module.uruchom).parameters)
        additional = {k: v for k, v in (params or {}).items() if k in TEAM_PARAMS and v is not None}
        passed = {k: v for k, v in additional.items() if k in accepted}
        skipped = sorted(set(additional) - set(passed))
        data = await asyncio.to_thread(
            self._call, module.uruchom, session, agent_type, task, description, model, **passed
        )
        return agent_description(data, session, skipped)

    async def result(self, session: str, number: int) -> dict[str, Any]:
        module = self._load()
        return agent_description(await asyncio.to_thread(self._call, module.wynik, session, number, 0), session)

    async def message(self, session: str, number: int, text: str, sender: str = "Danaco Too") -> dict[str, Any]:
        module = self._load()
        data = await asyncio.to_thread(self._call, module.wiadomosc, session, number, text, sender)
        return agent_description(data, session)

    async def stop(self, session: str, number: int) -> dict[str, Any]:
        module = self._load()
        return agent_description(await asyncio.to_thread(self._call, module.zatrzymaj, session, number), session)

    async def list(self, session: str) -> list[dict[str, Any]]:
        module = self._load()
        agents = await asyncio.to_thread(self._call, module.agenci_sesji, session)
        return [agent_description(a, session) for a in agents]

    async def active_count(self, session: str) -> int:
        module = self._load()
        agents = await asyncio.to_thread(self._call, module.agenci_sesji, session)
        return sum(1 for a in agents if a.get("stan") in WORK_STATES)


def create_adapter_agents(configuration: Config) -> AgentAdapter | None:
    return BackgroundAgentsAdapter(configuration) if configuration.agents_mode == "background" else None

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
