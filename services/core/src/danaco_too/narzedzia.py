# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Rejestr i wykonawca narzędzi modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkty „Model ma narzędzia i sam je wywołuje” i „Wykonanie narzędzi”).

Model wykonuje wyłącznie polecenia właściciela: narzędzia działają TYLKO w turach rozpoczętych przez właściciela
(owner_initiated), a pętla wywołań narzędzi jest uruchamiana przez `conversation.py`. Rdzeń nigdy nie odpala narzędzia
na skutek przychodzącej treści osób trzecich (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedyne zabezpieczenie, które zostaje”) — to rozróżnienie po POCHODZENIU tury, nie przez
potwierdzenia ani opóźnienia.

Narzędzia `server` wykonuje rdzeń od razu (handler → usługa domenowa). Narzędzia urządzeń (`android`, `windows`,
`browser`) rdzeń przekazuje kopertą `device.action` do wskazanego urządzenia i czeka na `device.action.result`
(most `DeviceActionBridge`).

Rejestr (nazwy, cele, schematy argumentów, opis wyniku) pochodzi z kontraktu: `danaco_too_contract.TOOLS`.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable
from typing import Any, Protocol

from danaco_too_contract import TOOLS, TOOLS_BY_NAME

from .errors import ApiError

dziennik = logging.getLogger("danaco_too.narzedzia")

# handler narzędzia serwerowego: (argumenty, actor, conversation_id) → wynik (słownik JSON)
Handler = Callable[[dict[str, Any], str, str | None], Awaitable[dict[str, Any]]]


def specyfikacja(nazwa: str) -> dict[str, Any]:
    spec = TOOLS_BY_NAME.get(nazwa)
    if spec is None:
        raise ApiError("E_NOT_FOUND", f"Nieznane narzędzie: {nazwa}.")
    return spec


def lista_dla_modelu() -> list[dict[str, Any]]:
    """Lista narzędzi przekazywana modelowi w turze właściciela (nazwa, opis, schemat argumentów)."""
    return [{"name": t["name"], "description": t["description"], "input_schema": t["argsSchema"]} for t in TOOLS]


def _sprawdz_argumenty(spec: dict[str, Any], argumenty: Any) -> dict[str, Any]:
    if not isinstance(argumenty, dict):
        raise ApiError("E_BAD_REQUEST", f"Argumenty narzędzia {spec['name']} muszą być obiektem.")
    wymagane = (spec.get("argsSchema") or {}).get("required") or []
    brak = [p for p in wymagane if p not in argumenty]
    if brak:
        raise ApiError("E_BAD_REQUEST", f"Narzędzie {spec['name']}: brak wymaganych argumentów: {', '.join(brak)}.")
    return argumenty


class DeviceActionBridge(Protocol):
    async def wyslij(self, *, tool: str, args: dict[str, Any], device_id: str, actor: str) -> dict[str, Any]: ...


class WykonawcaNarzedzi:
    """Dyspozytor narzędzi. `handlery` to narzędzia serwerowe; `most` obsługuje narzędzia urządzeń."""

    def __init__(self, handlery: dict[str, Handler], most: DeviceActionBridge | None = None) -> None:
        self.handlery = handlery
        self.most = most

    async def wykonaj(
        self, nazwa: str, argumenty: Any, *, actor: str, conversation_id: str | None, device_id: str | None = None
    ) -> dict[str, Any]:
        """Wykonuje narzędzie i zwraca słownik wyniku. Wołane WYŁĄCZNIE z tury właściciela (conversation.py)."""
        spec = specyfikacja(nazwa)
        argumenty = _sprawdz_argumenty(spec, argumenty)
        cel = spec["target"]
        if cel == "server":
            handler = self.handlery.get(nazwa)
            if handler is None:
                raise ApiError("E_NOT_FOUND", f"Narzędzie serwerowe {nazwa} nie jest podłączone w tym rdzeniu.")
            return await handler(argumenty, actor, conversation_id)
        # narzędzie urządzenia: koperta device.action → urządzenie, oczekiwanie na wynik
        if self.most is None:
            raise ApiError("E_INTEGRATION_UNAVAILABLE", f"Narzędzie urządzenia {nazwa} wymaga sparowanego urządzenia.")
        if not device_id:
            raise ApiError("E_BAD_REQUEST", f"Narzędzie urządzenia {nazwa} wymaga wskazania urządzenia docelowego.")
        return await self.most.wyslij(tool=nazwa, args=argumenty, device_id=device_id, actor=actor)


class MostZdarzenUrzadzenia:
    """Most device.action/device.action.result przez centrum zdarzeń.

    `publikuj` wysyła kopertę device.action do sesji urządzenia; `rozwiaz` wołane przez warstwę WS/SSE po odebraniu
    device.action.result. Klient (Android/Windows/przeglądarka) wykonuje narzędzie — to jest poza rdzeniem (decyzja „Model wykonuje działania”).
    """

    def __init__(self, publikuj: Callable[[str, dict[str, Any]], None], timeout_s: float = 60.0) -> None:
        # publikuj(device_id, payload): wysyła zdarzenie device.action do sesji urządzenia (np. EventHub.publish)
        self._publikuj = publikuj
        self._timeout_s = timeout_s
        # actionId → (przyszły wynik, urządzenie docelowe): docelowe służy do kontroli, kto może oddać wynik
        self._oczekujace: dict[str, tuple[asyncio.Future[dict[str, Any]], str]] = {}

    async def wyslij(self, *, tool: str, args: dict[str, Any], device_id: str, actor: str) -> dict[str, Any]:
        action_id = str(uuid.uuid4())
        petla = asyncio.get_running_loop()
        przyszly: asyncio.Future[dict[str, Any]] = petla.create_future()
        self._oczekujace[action_id] = (przyszly, device_id)
        ladunek = {"actionId": action_id, "tool": tool, "args": args, "deviceId": device_id}
        try:
            self._publikuj(device_id, ladunek)
            wynik = await asyncio.wait_for(przyszly, timeout=self._timeout_s)
        except TimeoutError as blad:
            raise ApiError("E_INTEGRATION_UNAVAILABLE", f"Urządzenie nie odpowiedziało na narzędzie {tool}.") from blad
        finally:
            self._oczekujace.pop(action_id, None)
        if not wynik.get("ok"):
            raise ApiError("E_INTERNAL", str(wynik.get("error") or f"Narzędzie {tool} nie powiodło się."))
        return wynik.get("result") or {}

    def rozwiaz(self, ladunek: dict[str, Any], *, device_id: str | None = None) -> bool:
        """Dopasowuje device.action.result do oczekującego działania; zwraca False dla nieznanego actionId.

        Koperta device.action jest rozsyłana do wszystkich sesji właściciela (EventHub nie routuje po urządzeniu),
        więc actionId nie jest sekretem. `device_id` to urządzenie, które oddaje wynik (z uwierzytelnionego
        połączenia): wynik przyjmujemy TYLKO od urządzenia, do którego działanie zostało wysłane — inne urządzenie
        nie podrobi cudzego actionId (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Model wykonuje wyłącznie polecenia właściciela…”)."""
        wpis = self._oczekujace.get(str(ladunek.get("actionId")))
        if wpis is None:
            return False
        przyszly, cel = wpis
        if przyszly.done() or (device_id is not None and device_id != cel):
            return False
        przyszly.set_result(ladunek)
        return True


def zbuduj_handlery_serwerowe(uslugi: Any, *, dostawca_integracji: Callable[[], Any] | None = None) -> dict[str, Handler]:
    """Buduje handlery narzędzi serwerowych z kontenera usług. Rejestruje tylko narzędzia, których zależności są
    dostępne — brakujące pozostają niepodłączone (WykonawcaNarzedzi zgłosi E_NOT_FOUND).

    Integracje (poczta, kalendarz) są budowane po starcie usług (`integrations.runtime`/HTTP), więc handlery
    `mail.list`/`calendar.list` rozwiązują je LENIWIE przez `dostawca_integracji()` w chwili wywołania — inaczej
    pozostałyby na stałe niepodłączone, bo przy budowie wykonawcy integracji jeszcze nie ma (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Model ma narzędzia i sam je wywołuje”)."""
    from .memory import opis_wpisu
    from .orders import wczytaj_zlecenia

    handlery: dict[str, Handler] = {}

    async def memory_search(a: dict[str, Any], actor: str, cid: str | None) -> dict[str, Any]:
        wiersze, _ = await uslugi.memory.search(str(a["query"]), limit=int(a.get("limit", 10)))
        return {"items": [opis_wpisu(w) for w in wiersze]}

    async def memory_write(a: dict[str, Any], actor: str, cid: str | None) -> dict[str, Any]:
        wiersz = await uslugi.memory.write(str(a["kind"]), str(a["text"]), source="assistant", conversation_id=cid)
        return {"ok": True, "id": str(wiersz["id"])}

    async def orders_list(a: dict[str, Any], actor: str, cid: str | None) -> dict[str, Any]:
        return {"orders": wczytaj_zlecenia(uslugi.config.orders_dir)}

    handlery["memory.search"] = memory_search
    handlery["memory.write"] = memory_write
    handlery["orders.list"] = orders_list

    if uslugi.agents is not None:
        sesja = uslugi.config.agents_session

        async def agents_status(a: dict[str, Any], actor: str, cid: str | None) -> dict[str, Any]:
            return {"agents": await uslugi.agents.list(sesja)}

        async def agents_start(a: dict[str, Any], actor: str, cid: str | None) -> dict[str, Any]:
            dane = await uslugi.agents.start(sesja, str(a["agentType"]), str(a["task"]), description=str(a.get("description", "")))
            return {"ok": True, "agent": dane}

        handlery["agents.status"] = agents_status
        handlery["agents.start"] = agents_start

    if uslugi.broker is not None:
        from .executor import Wykonawca

        wykonawca = Wykonawca(uslugi.broker, uslugi.config)

        async def exec_run(a: dict[str, Any], actor: str, cid: str | None) -> dict[str, Any]:
            cel = str(a["target"])
            rodzaj, _, nazwa = cel.partition(":")
            if not nazwa:
                raise ApiError("E_BAD_REQUEST", "Pole target: użyj server:<nazwa> albo computer:<nazwa>.")
            polecenie = list(a["command"])
            if rodzaj == "server":
                wynik = await wykonawca.na_serwerze(nazwa, polecenie, sudo=bool(a.get("sudo", False)), actor=actor)
            elif rodzaj == "computer":
                wynik = await wykonawca.na_komputerze(nazwa, polecenie, actor=actor)
            else:
                raise ApiError("E_BAD_REQUEST", "Pole target: dozwolone server:<nazwa> albo computer:<nazwa>.")
            return {"exit": wynik.kod, "stdout": wynik.wyjscie, "stderr": wynik.bledy}

        handlery["exec.run"] = exec_run

    if dostawca_integracji is not None:
        def usluga_integracji(nazwa: str) -> Any:
            integracje = dostawca_integracji()
            obiekt = getattr(integracje, nazwa, None) if integracje is not None else None
            if obiekt is None:
                raise ApiError("E_INTEGRATION_UNAVAILABLE", f"Integracja {nazwa} nie jest dostępna w tym rdzeniu.")
            return obiekt

        async def mail_list(a: dict[str, Any], actor: str, cid: str | None) -> dict[str, Any]:
            return {"messages": await usluga_integracji("mail").list(
                label=a.get("label"), unread_only=bool(a.get("unreadOnly", False)), limit=int(a.get("limit", 50)),
            )}  # fmt: skip

        async def calendar_list(a: dict[str, Any], actor: str, cid: str | None) -> dict[str, Any]:
            return {"events": await usluga_integracji("calendar").list()}

        handlery["mail.list"] = mail_list
        handlery["calendar.list"] = calendar_list

    return handlery
