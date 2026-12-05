# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/tools.py
# Responsibility:   Implements tools.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Rejestr i wykonawca narzędzi modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkty „Model ma narzędzia i sam je wywołuje” i „Wykonanie narzędzi”).

Model wykonuje wyłącznie polecenia Danaco Official: narzędzia działają TYLKO w turach rozpoczętych przez Danaco Official
(owner_initiated), a pętla wywołań narzędzi jest uruchamiana przez `conversation.py`. Rdzeń nigdy nie odpala narzędzia
na skutek przychodzącej treści osób trzecich (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Jedyne zabezpieczenie, które zostaje”) — to rozróżnienie po POCHODZENIU tury, nie przez
potwierdzenia ani opóźnienia.

Narzędzia `server` wykonuje rdzeń od razu (handler, następnie usługa domenowa). Narzędzia urządzeń (`android`, `windows`,
`browser`) rdzeń przekazuje kopertą `device.action` do wskazanego urządzenia i czeka na `device.action.result`
(adapter `DeviceActionBridge`).

Rejestr (nazwy, cele, schematy argumentów, opis wyniku) pochodzi z kontraktu: `danaco_too_contract.TOOLS`.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable
from typing import Any, Protocol

from danaco_too_contract import TOOLS, TOOLS_BY_NAME

from .config import DEFAULTS
from .errors import ApiError

log = logging.getLogger("danaco_too.tools")

# Handler narzędzia serwerowego przyjmuje (argumenty, actor, conversation_id) i zwraca wynik (słownik JSON).
Handler = Callable[[dict[str, Any], str, str | None], Awaitable[dict[str, Any]]]


def specification(name: str) -> dict[str, Any]:
    spec = TOOLS_BY_NAME.get(name)
    if spec is None:
        raise ApiError("E_NOT_FOUND", f"Nieznane narzędzie: {name}.")
    return spec


def list_for_model() -> list[dict[str, Any]]:
    """Funkcja zwraca listę narzędzi przekazywaną modelowi w turze Danaco Official (nazwa, opis, schemat argumentów)."""
    return [{"name": t["name"], "description": t["description"], "input_schema": t["argsSchema"]} for t in TOOLS]


def _check_arguments(spec: dict[str, Any], args: Any) -> dict[str, Any]:
    if not isinstance(args, dict):
        raise ApiError("E_BAD_REQUEST", f"Argumenty narzędzia {spec['name']} muszą być obiektem.")
    required = (spec.get("argsSchema") or {}).get("required") or []
    missing = [p for p in required if p not in args]
    if missing:
        raise ApiError("E_BAD_REQUEST", f"Narzędzie {spec['name']}: brak wymaganych argumentów: {', '.join(missing)}.")
    return args


class DeviceActionBridge(Protocol):
    async def send(self, *, tool: str, args: dict[str, Any], device_id: str, actor: str) -> dict[str, Any]: ...


class ToolExecutor:
    """To dyspozytor narzędzi. `handlers` to narzędzia serwerowe; `bridge` obsługuje narzędzia urządzeń."""

    def __init__(self, handlers: dict[str, Handler], bridge: DeviceActionBridge | None = None) -> None:
        self.handlers = handlers
        self.bridge = bridge

    async def execute(
        self, name: str, args: Any, *, actor: str, conversation_id: str | None, device_id: str | None = None
    ) -> dict[str, Any]:
        """Wykonuje narzędzie i zwraca słownik wyniku. Jest wołane WYŁĄCZNIE z tury Danaco Official (conversation.py)."""
        spec = specification(name)
        args = _check_arguments(spec, args)
        target = spec["target"]
        if target == "server":
            handler = self.handlers.get(name)
            if handler is None:
                raise ApiError("E_NOT_FOUND", f"Narzędzie serwerowe {name} nie jest podłączone w tym rdzeniu.")
            return await handler(args, actor, conversation_id)
        # Narzędzie urządzenia: koperta device.action trafia do urządzenia, po czym następuje oczekiwanie na wynik.
        if self.bridge is None:
            raise ApiError("E_INTEGRATION_UNAVAILABLE", f"Narzędzie urządzenia {name} wymaga sparowanego urządzenia.")
        if not device_id:
            raise ApiError("E_BAD_REQUEST", f"Narzędzie urządzenia {name} wymaga wskazania urządzenia docelowego.")
        return await self.bridge.send(tool=name, args=args, device_id=device_id, actor=actor)


class DeviceEventBridge:
    """Adapter device.action/device.action.result działa przez centrum zdarzeń.

    `publish` wysyła kopertę device.action do sesji urządzenia; `resolve` jest wołane przez warstwę WS/SSE po odebraniu
    device.action.result. Klient (Android/Windows/przeglądarka) wykonuje narzędzie — to jest poza rdzeniem (decyzja „Model wykonuje działania”).
    """

    def __init__(self, publish: Callable[[str, dict[str, Any]], None], timeout_s: float = DEFAULTS.tools_timeout_s) -> None:
        # `publikuj(device_id`, payload): wysyła zdarzenie device.action do sesji urządzenia (na przykład EventHub.publish).
        self._publish = publish
        self._timeout_s = timeout_s
        # `actionId`, następnie (przyszły wynik, urządzenie docelowe): docelowe służy do kontroli, kto może oddać wynik.
        self._pending: dict[str, tuple[asyncio.Future[dict[str, Any]], str]] = {}

    async def send(self, *, tool: str, args: dict[str, Any], device_id: str, actor: str) -> dict[str, Any]:
        action_id = str(uuid.uuid4())
        loop = asyncio.get_running_loop()
        future: asyncio.Future[dict[str, Any]] = loop.create_future()
        self._pending[action_id] = (future, device_id)
        payload = {"actionId": action_id, "tool": tool, "args": args, "deviceId": device_id}
        try:
            self._publish(device_id, payload)
            result = await asyncio.wait_for(future, timeout=self._timeout_s)
        except TimeoutError as error:
            raise ApiError("E_INTEGRATION_UNAVAILABLE", f"Urządzenie nie odpowiedziało na narzędzie {tool}.") from error
        finally:
            self._pending.pop(action_id, None)
        if not result.get("ok"):
            raise ApiError("E_INTERNAL", str(result.get("error") or f"Narzędzie {tool} nie powiodło się."))
        return result.get("result") or {}

    def resolve(self, payload: dict[str, Any], *, device_id: str | None = None) -> bool:
        """Dopasowuje device.action.result do oczekującego działania; zwraca False dla nieznanego actionId.

        Koperta device.action jest rozsyłana do wszystkich sesji Danaco Official (EventHub nie routuje po urządzeniu),
        więc actionId nie jest sekretem. `device_id` to urządzenie, które oddaje wynik (z uwierzytelnionego
        połączenia): wynik przyjmujemy TYLKO od urządzenia, do którego działanie zostało wysłane — inne urządzenie
        nie podrobi cudzego actionId (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Model wykonuje wyłącznie polecenia Danaco Official…”)."""
        entry = self._pending.get(str(payload.get("actionId")))
        if entry is None:
            return False
        future, target = entry
        if future.done() or (device_id is not None and device_id != target):
            return False
        future.set_result(payload)
        return True


def build_server_handlers(services: Any, *, integration_provider: Callable[[], Any] | None = None) -> dict[str, Handler]:
    """Buduje handlery narzędzi serwerowych z kontenera usług. Rejestruje tylko narzędzia, których zależności są
    dostępne — brakujące pozostają niepodłączone (WykonawcaNarzedzi zgłosi E_NOT_FOUND).

    Integracje (poczta, kalendarz) są budowane po starcie usług (`integrations.runtime`/HTTP), więc handlery
    `mail.list`/`calendar.list` rozwiązują je LENIWIE przez `integration_provider()` w chwili wywołania — inaczej
    pozostałyby na stałe niepodłączone, bo przy budowie wykonawcy integracji jeszcze nie ma (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Model ma narzędzia i sam je wywołuje”)."""
    from .memory import entry_description
    from .orders import load_orders

    handlers: dict[str, Handler] = {}

    async def memory_search(a: dict[str, Any], actor: str, conversation_id: str | None) -> dict[str, Any]:
        lines, _ = await services.memory.search(str(a["query"]), limit=int(a.get("limit", 10)))
        return {"items": [entry_description(w) for w in lines]}

    async def memory_write(a: dict[str, Any], actor: str, conversation_id: str | None) -> dict[str, Any]:
        line = await services.memory.write(str(a["kind"]), str(a["text"]), source="assistant", conversation_id=conversation_id)
        return {"ok": True, "id": str(line["id"])}

    async def orders_list(a: dict[str, Any], actor: str, conversation_id: str | None) -> dict[str, Any]:
        return {"orders": load_orders(services.config.orders_dir)}

    handlers["memory.search"] = memory_search
    handlers["memory.write"] = memory_write
    handlers["orders.list"] = orders_list

    if services.agents is not None:
        session = services.config.agents_session

        async def agents_status(a: dict[str, Any], actor: str, conversation_id: str | None) -> dict[str, Any]:
            return {"agents": await services.agents.list(session)}

        async def agents_start(a: dict[str, Any], actor: str, conversation_id: str | None) -> dict[str, Any]:
            data = await services.agents.start(session, str(a["agentType"]), str(a["task"]), description=str(a.get("description", "")))
            return {"ok": True, "agent": data}

        handlers["agents.status"] = agents_status
        handlers["agents.start"] = agents_start

    if services.broker is not None:
        from .executor import Executor

        executor = Executor(services.broker, services.config)

        async def exec_run(a: dict[str, Any], actor: str, conversation_id: str | None) -> dict[str, Any]:
            target = str(a["target"])
            kind, _, name = target.partition(":")
            if not name:
                raise ApiError("E_BAD_REQUEST", "Pole target: użyj server:<nazwa> albo computer:<nazwa>.")
            command = list(a["command"])
            if kind == "server":
                result = await executor.on_server(name, command, sudo=bool(a.get("sudo", False)), actor=actor)
            elif kind == "computer":
                result = await executor.on_computer(name, command, actor=actor)
            else:
                raise ApiError("E_BAD_REQUEST", "Pole target: dozwolone server:<nazwa> albo computer:<nazwa>.")
            return {"exit": result.code, "stdout": result.output, "stderr": result.errors}

        handlers["exec.run"] = exec_run

    if integration_provider is not None:
        def integration_service(name: str) -> Any:
            integrations = integration_provider()
            record = getattr(integrations, name, None) if integrations is not None else None
            if record is None:
                raise ApiError("E_INTEGRATION_UNAVAILABLE", f"Integracja {name} nie jest dostępna w tym rdzeniu.")
            return record

        async def mail_list(a: dict[str, Any], actor: str, conversation_id: str | None) -> dict[str, Any]:
            return {"messages": await integration_service("mail").list(
                label=a.get("label"), unread_only=bool(a.get("unreadOnly", False)), limit=int(a.get("limit", 50)),
            )}  # fmt: skip

        async def calendar_list(a: dict[str, Any], actor: str, conversation_id: str | None) -> dict[str, Any]:
            return {"events": await integration_service("calendar").list()}

        handlers["mail.list"] = mail_list
        handlers["calendar.list"] = calendar_list

    return handlers

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
