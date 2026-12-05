# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/modelgate.py
# Responsibility:   Implements modelgate.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Brama modelu, wariant B (decyzja „Ścieżka dostępu do modelu”): proces Code CLI bez narzędzi w trybie strumienia JSON.

Rdzeń nie wywołuje API modelu bezpośrednio. Uruchamia proces miejsca `danaco-too/{voice,classifier,drafter}`
(pusta lista narzędzi w konfiguracji miejsca), przekazuje prompt na standardowe wejście i czyta strumień JSON
(jedno zdarzenie na wiersz) — ten sam format emituje mock tests/integration/mocks/mock_model.py.

Gwarancje egzekwowane tutaj, zależne od POCHODZENIA tury (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Jedyne zabezpieczenie, które zostaje”):
- w turze bez polecenia Danaco Official (official_initiated=False — klasyfikacja/streszczenie treści osób trzecich):
  zdarzenie inicjalizacji musi mieć pustą listę `tools` (inaczej ModelPolicyError), a każde `tool_use` jest
  odrzucane i zgłaszane — rdzeń niczego nie wykonuje na podstawie takiego wyjścia;
- w turze Danaco Official (official_initiated=True): model ma narzędzia, a `tool_use` jest przekazywane jako zdarzenie
  kind="tool_use" do pętli wywołań narzędzi w conversation.py — rdzeń je wykonuje i zwraca wynik modelowi;
- stderr procesu nie jest czytany ani zapisywany (mógłby zawierać treść), a prompt nie trafia do dzienników.

Prawdziwa droga (rozwiązanie polecenia przez `danaco-code-cli command <miejsce>`, konto w grupie
`danaco-code-cli`, brama 127.0.0.1:18480) wymaga założonego konta — dowód z modelem w sesji z tokenem.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Protocol

from .config import Config, system_environment
from .constants import LINE_LIMIT_B
from .errors import ApiError
from .policy import check_model_event

# Flagi trybu strumienia są dopisywane do wiersza polecenia miejsca (wariant B).
STREAM_FLAGS = ["--print", "--output-format", "stream-json", "--include-partial-messages", "--verbose"]
ALLOWED_ENVIRONMENT = ("PATH", "HOME", "USER", "LANG", "LC_ALL")
# Limit jednego wiersza strumienia JSON: domyślne 64 KiB asyncio kończyłoby długą turę (duży wiersz `assistant`/`result`).


class ModelPolicyError(Exception):
    """Proces modelu naruszył zasady (narzędzia dostępne w sesji) — wynik odrzucony, proces zakończony."""


class ModelUnavailable(Exception):
    """Proces modelu nie wystartował, przekroczył czas albo zakończył się błędem."""


@dataclass
class ModelEvent:
    kind: str  # Init | delta | final | result | rejected | error | tool_use.
    text: str = ""
    data: dict[str, Any] = field(default_factory=dict)


class ModelGate(Protocol):
    def run(
        self, *, conversation_id: str, prompt: str, resume_session: str | None, official_initiated: bool = False
    ) -> AsyncIterator[ModelEvent]: ...


class CodeCliModelGate:
    """Adapter procesu Code CLI. `command` jest statyczne (mock, testy) albo rozwiązywane z miejsca (produkcja)."""

    def __init__(self, configuration: Config, command: list[str] | None = None) -> None:
        self.configuration = configuration
        self.command = command if command is not None else (configuration.model_command or None)

    async def _resolve_command(self) -> tuple[list[str], dict[str, str]]:
        """Produkcja: `danaco-code-cli command <miejsce>` zwraca program, argumenty i zmienne środowiska."""
        environment = system_environment(ALLOWED_ENVIRONMENT)
        if self.command:
            return list(self.command), environment
        try:
            process = await asyncio.create_subprocess_exec(
                self.configuration.code_cli_program, "command", self.configuration.model_place,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL, env=environment,
            )  # fmt: skip
            output, _ = await asyncio.wait_for(process.communicate(), timeout=self.configuration.model_resolve_timeout_s)
            data = json.loads(output)  # Klucze `program`, `argumenty`, `zmienne`: format zewnętrznego programu danaco-code-cli.
            command = [data["program"], *data["argumenty"], *STREAM_FLAGS]
            config_directory = os.path.join(self.configuration.data_dir or system_environment(("HOME",)).get("HOME", ""), ".claude")
            for key, value in (data.get("zmienne") or {}).items():
                if not str(value).startswith("<"):
                    environment[key] = str(value)
                elif key == "CLAUDE_CONFIG_DIR":
                    # Zamiennik „<katalog konfiguracji miejsca>” oznacza katalog danych konta programu (ten sam co HOME jednostki).
                    environment[key] = config_directory
            environment.setdefault("CLAUDE_CONFIG_DIR", config_directory)
            # Brama Code CLI: Code CLI dostaje adres lokalny bramy i mock tokenu zamiast tokenu konta modelu.
            gate = _gate_settings(self.configuration.gate_file)
            if gate:
                environment["ANTHROPIC_BASE_URL"] = gate["address"]
                environment["CLAUDE_CODE_OAUTH_TOKEN"] = gate["stub"]
        except (OSError, TimeoutError, ValueError, KeyError) as error:
            raise ModelUnavailable("nie udało się rozwiązać polecenia miejsca modelu") from error
        return command, environment

    async def run(
        self, *, conversation_id: str, prompt: str, resume_session: str | None, official_initiated: bool = False
    ) -> AsyncIterator[ModelEvent]:
        command, environment = await self._resolve_command()
        if resume_session and not self.command:
            command += ["--resume", resume_session]
        environment["DANACO_TOO_CONVERSATION"] = conversation_id
        try:
            process = await asyncio.create_subprocess_exec(
                *command, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL, env=environment, limit=LINE_LIMIT_B,
            )  # fmt: skip
        except OSError as error:
            raise ModelUnavailable("proces modelu nie wystartował") from error
        assert process.stdin is not None and process.stdout is not None
        try:
            try:
                process.stdin.write(prompt.encode("utf-8"))
                await process.stdin.drain()
            except (BrokenPipeError, ConnectionResetError):
                pass  # Proces mógł zakończyć się przed odczytem promptu — wynik oceni strumień wyjścia.
            finally:
                with contextlib.suppress(Exception):
                    process.stdin.close()
            result_seen = False
            async with asyncio.timeout(self.configuration.model_timeout_s):
                while True:
                    try:
                        line = await process.stdout.readline()
                    except (ValueError, asyncio.LimitOverrunError) as error:  # Wiersz jest dłuższy niż LIMIT_WIERSZA_B.
                        raise ModelUnavailable("wiersz strumienia modelu przekracza dozwolony rozmiar") from error
                    if not line:
                        break
                    event = _parse_lines(line)
                    if event is None:
                        continue
                    for result in _translate(event, official_initiated=official_initiated):
                        if result.kind == "result":
                            result_seen = True
                        yield result
            await process.wait()
            if not result_seen:
                raise ModelUnavailable("proces modelu zakończył się bez zdarzenia wyniku")
        except TimeoutError as error:
            raise ModelUnavailable("przekroczono czas odpowiedzi modelu") from error
        finally:
            if process.returncode is None:
                with contextlib.suppress(ProcessLookupError):
                    process.kill()
                with contextlib.suppress(Exception):
                    await process.wait()


def _gate_settings(path: str) -> dict[str, str] | None:
    """Adres i mock tokenu bramy API Code CLI z pliku konfiguracji bramy (opcja DANACO_TOO_GATE_FILE); brak pliku albo brama wyłączona, następnie None."""
    try:
        with open(path, encoding="utf-8") as file:
            data = json.load(file)
    except (OSError, ValueError):
        return None
    # Klucze `wlaczona`, `adres`, `atrapa` tworzą format zewnętrznego pliku konfiguracji bramy (nie naszą nazwę), nazwy-ok.
    if not isinstance(data, dict) or not data.get("wlaczona") or not data.get("adres") or not data.get("atrapa"):
        return None
    return {"address": str(data["adres"]), "stub": str(data["atrapa"])}


def _parse_lines(line: bytes) -> dict[str, Any] | None:
    try:
        event = json.loads(line)
    except ValueError:
        return None
    return event if isinstance(event, dict) else None


def _translate(event: dict[str, Any], *, official_initiated: bool = False) -> list[ModelEvent]:
    kind = event.get("type")
    if kind == "system" and event.get("subtype") == "init":
        tools = event.get("tools")
        if not official_initiated and tools != []:
            # Tura bez polecenia Danaco Official: brak narzędzi jest wymagany; brak pola `tools` też jest naruszeniem.
            raise ModelPolicyError("sesja modelu ma dostępne narzędzia (oczekiwano pustej listy)")
        return [ModelEvent("init", data={"tools": list(tools or []), "session_id": event.get("session_id"),
                                         "model": event.get("model")})]  # fmt: skip
    check = check_model_event(event, official_initiated=official_initiated)
    if not check.ok:
        return [ModelEvent("rejected", data={"reason": check.reason})]
    if kind == "stream_event":
        delta = (event.get("event") or {}).get("delta") or {}
        if delta.get("type") == "text_delta" and isinstance(delta.get("text"), str):
            return [ModelEvent("delta", text=delta["text"])]
        return []
    if kind == "assistant":
        content = (event.get("message") or {}).get("content") or []
        text = "".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")
        results: list[ModelEvent] = [ModelEvent("final", text=text)] if text else []
        if official_initiated:
            # W turze Danaco Official model wykonuje polecenia: wywołania narzędzi przekazujemy do pętli rdzenia.
            for b in content:
                if isinstance(b, dict) and b.get("type") in {"tool_use", "server_tool_use"}:
                    results.append(ModelEvent("tool_use", data={
                        "id": b.get("id"), "name": b.get("name"), "input": b.get("input") or {},
                    }))  # fmt: skip
        return results
    if kind == "result":
        usage = event.get("usage") or {}
        return [
            ModelEvent(
                "result", text=str(event.get("result") or ""),
                data={
                    "is_error": bool(event.get("is_error")), "session_id": event.get("session_id"),
                    "api_error_status": event.get("api_error_status"), "subtype": event.get("subtype"),
                    "cost_usd": float(event.get("total_cost_usd") or 0),
                    "input_tokens": int(usage.get("input_tokens") or 0),
                    "output_tokens": int(usage.get("output_tokens") or 0),
                    "cache_read_tokens": int(usage.get("cache_read_input_tokens") or 0),
                    "cache_write_tokens": int(usage.get("cache_creation_input_tokens") or 0),
                },
            )
        ]  # fmt: skip
    return []


def create_gate(configuration: Config) -> ModelGate | None:
    if configuration.model_mode == "cli":
        return CodeCliModelGate(configuration)
    return None


def require_gate(gate: ModelGate | None) -> ModelGate:
    if gate is None:
        raise ApiError("E_MODEL_UNAVAILABLE", "Asystent jest wyłączony na tym serwerze (model_mode=off).")
    return gate

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
