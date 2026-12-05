# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/executor.py
# Responsibility:   Implements executor.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Adapter wykonawczy: zadania na serwerach i komputerze z poświadczeniami z magazynu poświadczeń (przez PrivilegeBroker).

Zadania kolejki (worker):
  exec.server    {"server": "<nazwa>", "command": ["arg", …], "sudo": true|false}   — hasło `server_sudo` przez stdin sudo -S
  exec.computer  {"computer": "<nazwa>", "command": ["arg", …]}                    — tunel SSH `computer_tunnel` (klucz albo hasło)
Polecenie jest listą argumentów (bez interpretacji powłoki po stronie rdzenia); kod wyjścia ≠ 0 = błąd zadania (ponowienie).
Odwołany albo brakujący dostęp = błąd zadania bez ponowień po stronie magazynu poświadczeń (ApiError). Wyjście procesu nie trafia do dziennika.

Zabezpieczenia: nazwa serwera musi pasować do `SERVER_PATTERN` i mieć aktywny wpis `server_sudo` w magazynie poświadczeń (także bez sudo);
cel SSH jest poprzedzony `--`, a `ProxyCommand` i `LocalCommand` są wyłączone; zleceniodawca będący odwołanym urządzeniem
nie wykonuje niczego. Każde wykonanie zostawia w audycie wpisy `exec.run` (start i koniec) ze skrótem SHA-256 polecenia,
bez jego treści.
"""

from __future__ import annotations

import hashlib
import logging
import re
import shlex
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import asyncpg

from .config import DEFAULTS, Config, system_environment
from .errors import ApiError
from .policy import action_level
from .privilege_broker import PrivilegeBroker, ProcessResult

log = logging.getLogger("danaco_too.executor")
EXECUTOR_ACTOR = "system:executor"


def _ssh_options(connect_timeout_s: int) -> list[str]:
    return ["-o", f"ConnectTimeout={connect_timeout_s}", "-o", "StrictHostKeyChecking=accept-new", "-o", "LogLevel=ERROR",
            "-o", "ProxyCommand=none", "-o", "PermitLocalCommand=no"]  # fmt: skip


SERVER_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")


def computer_ssh_argv(
    program: str, scope: dict[str, Any], command: list[str], connect_timeout_s: int = DEFAULTS.executor_ssh_connect_timeout_s
) -> tuple[list[str], dict[str, str]]:
    """Funkcja buduje argumenty `ssh` do komputera według zakresu dostępu; klucz i hasło są tylko znacznikami plików brokera."""
    target = f"{scope['user']}@{scope['host']}"
    if scope.get("auth") == "key":
        argv = [program, "-i", "{key_file}", "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", *_ssh_options(connect_timeout_s)]
        env: dict[str, str] = {}
    else:
        argv = [program, "-o", "PreferredAuthentications=password", "-o", "PubkeyAuthentication=no",
                "-o", "NumberOfPasswordPrompts=1", *_ssh_options(connect_timeout_s)]  # fmt: skip
        env = {"SSH_ASKPASS": "{askpass}", "SSH_ASKPASS_REQUIRE": "force"}
    argv += ["-p", str(scope.get("port", 22)), "--", target, *([shlex.join(command)] if command else [])]
    return argv, env


def server_ssh_argv(
    program: str, ssh_target: str, command: list[str], connect_timeout_s: int = DEFAULTS.executor_ssh_connect_timeout_s
) -> list[str]:
    return [program, "-o", "BatchMode=yes", *_ssh_options(connect_timeout_s), "--", ssh_target, shlex.join(command)]


def validate_server(server: Any) -> str:
    """Nazwa serwera z zadania może zawierać tylko znaki nazwy hosta, bez początkowego `-` (opcje ssh) i bez znaków specjalnych."""
    if not isinstance(server, str) or not SERVER_PATTERN.match(server):
        raise ApiError("E_BAD_REQUEST", "Pole server ma nieprawidłową nazwę serwera.")
    return server


def _command_list(
    value: Any, args_limit: int = DEFAULTS.executor_args_limit, argument_limit: int = DEFAULTS.executor_argument_limit
) -> list[str]:
    if (
        not isinstance(value, list) or not 1 <= len(value) <= args_limit
        or not all(isinstance(a, str) and 0 < len(a) <= argument_limit and "\x00" not in a for a in value)
    ):
        raise ApiError("E_BAD_REQUEST", f"Pole command musi być niepustą listą tekstów (do {args_limit} argumentów).")
    return list(value)


class Executor:
    def __init__(self, broker: PrivilegeBroker, configuration: Config) -> None:
        self.broker = broker
        self.configuration = configuration

    async def on_server(self, server: str, command: list[str], *, sudo: bool = False, timeout_s: float | None = None,
                          actor: str = EXECUTOR_ACTOR) -> ProcessResult:  # fmt: skip
        """Polecenie na serwerze przez SSH; z `sudo` — `sudo -S -p ''` z hasłem z magazynu poświadczeń na stdin (hasło nie trafia do argv)."""
        server = validate_server(server)
        command = _command_list(command, self.configuration.executor_args_limit, self.configuration.executor_argument_limit)
        program = self.configuration.ssh_program
        connect = self.configuration.executor_ssh_connect_timeout_s
        timeout_s = self.configuration.executor_timeout_s if timeout_s is None else timeout_s
        if not sudo:
            # Także bez sudo cel musi być serwerem znanym magazynowi poświadczeń (aktywny wpis server_sudo); cel SSH bierzemy z jego zakresu.
            scope = await self.broker.access_scope("server_sudo", server)
            code, output, errors, time = await self.broker.launcher(
                server_ssh_argv(program, scope.get("sshTarget") or server, command, connect), None,
                _base_environment(self.configuration.fallback_path), timeout_s
            )
            return ProcessResult(code, output.decode("utf-8", "replace")[:4000], errors.decode("utf-8", "replace")[:4000], time)

        def args(scope: dict[str, Any]) -> tuple[list[str], dict[str, str]]:
            return server_ssh_argv(program, scope.get("sshTarget") or server, ["sudo", "-S", "-p", "", *command], connect), {}

        return await self.broker.execute("server_sudo", server, args, target="exec.server", actor=actor,
                                         stdin_field="password", timeout_s=timeout_s)  # fmt: skip

    async def on_computer(self, computer: str, command: list[str], *, timeout_s: float | None = None,
                            actor: str = EXECUTOR_ACTOR) -> ProcessResult:  # fmt: skip
        command = _command_list(command, self.configuration.executor_args_limit, self.configuration.executor_argument_limit)
        program = self.configuration.ssh_program
        connect = self.configuration.executor_ssh_connect_timeout_s
        timeout_s = self.configuration.executor_timeout_s if timeout_s is None else timeout_s

        def args(scope: dict[str, Any]) -> tuple[list[str], dict[str, str]]:
            return computer_ssh_argv(program, scope, command, connect)

        return await self.broker.execute("computer_tunnel", computer, args, target="exec.computer", actor=actor,
                                         timeout_s=timeout_s)  # fmt: skip

    async def unlock_session(self, session: str, argv: list[str], *, timeout_s: float | None = None, actor: str = EXECUTOR_ACTOR) -> ProcessResult:
        """Podaje hasło `session_password` na stdin wskazanego procesu odblokowującego sesję Code CLI."""
        timeout_s = self.configuration.executor_unlock_timeout_s if timeout_s is None else timeout_s
        return await self.broker.execute("session_password", session, argv, target="session.unlock", actor=actor,
                                         stdin_field="password", timeout_s=timeout_s)  # fmt: skip


def _base_environment(fallback_path: str) -> dict[str, str]:
    return {"PATH": system_environment(("PATH",)).get("PATH", fallback_path), "LANG": "C.UTF-8"}


def command_hash(command: list[str]) -> str:
    """SHA-256 (hex) polecenia w postaci, w jakiej trafia do powłoki zdalnej; do audytu zamiast treści."""
    return hashlib.sha256(shlex.join(command).encode("utf-8")).hexdigest()


async def _check_requester(executor: Executor, requester: str) -> None:
    """Zadanie założone przez urządzenie (`device:<id>`) nie wykona się, jeśli urządzenie zostało odwołane."""
    if not requester.startswith("device:"):
        return
    try:
        identifier = uuid.UUID(requester.removeprefix("device:"))
    except ValueError as error:
        raise ApiError("E_UNAUTHORIZED") from error
    revoked = await executor.broker.audit.pool.fetchrow("SELECT revoked_at FROM devices WHERE id = $1", identifier)
    if revoked is None:
        raise ApiError("E_UNAUTHORIZED")
    if revoked["revoked_at"] is not None:
        raise ApiError("E_DEVICE_REVOKED")


async def _execute_with_audit(
    executor: Executor, task: asyncpg.Record, target: dict[str, Any], raw_command: Any,
    run: Callable[[list[str]], Awaitable[ProcessResult]], validate_target: Callable[[], object] | None = None,
) -> None:  # fmt: skip
    """Wspólna ścieżka exec.* obejmuje kontrolę zleceniodawcy, audyt `exec.run` (start i koniec), uruchomienie i kod wyjścia."""
    audit = executor.broker.audit
    requester = str(task["created_by"] or "system")
    level = action_level("exec.run")
    params: dict[str, Any] = {"job": task["id"], **target}

    async def save(audit_result: str, **additional: Any) -> None:
        await audit.record(requester, "exec.run", level, audit_result, plane="system", params={**params, **additional})

    try:
        if validate_target is not None:
            validate_target()
        command = _command_list(raw_command, executor.configuration.executor_args_limit, executor.configuration.executor_argument_limit)
        await _check_requester(executor, requester)
    except ApiError as error:
        await save(f"denied:{error.code}")
        raise
    params["command_sha256"] = command_hash(command)
    await save("start")
    try:
        result = await run(command)
    except ApiError as error:
        await save(f"error:{error.code}")
        raise
    except Exception:
        await save("error:exception")
        raise
    await save("ok" if result.code == 0 else "error:exit", exit=result.code)
    log.info("zadanie exec.run", extra={"job": task["id"], "exit": result.code})
    if result.code != 0:
        raise RuntimeError(f"exit {result.code}")


def executor_handlers(executor: Executor) -> dict[str, Any]:
    async def exec_server(task: asyncpg.Record) -> None:
        data = task["payload"] or {}
        server = data.get("server")
        if not isinstance(server, str) or not server:
            raise ApiError("E_BAD_REQUEST", "Pole server jest wymagane.")
        sudo = bool(data.get("sudo", False))

        async def run(command: list[str]) -> ProcessResult:
            return await executor.on_server(server, command, sudo=sudo)

        await _execute_with_audit(executor, task, {"server": server[:100], "sudo": sudo}, data.get("command"), run,
                                 lambda: validate_server(server))  # fmt: skip

    async def exec_computer(task: asyncpg.Record) -> None:
        data = task["payload"] or {}
        computer = data.get("computer")
        if not isinstance(computer, str) or not computer:
            raise ApiError("E_BAD_REQUEST", "Pole computer jest wymagane.")

        async def run(command: list[str]) -> ProcessResult:
            return await executor.on_computer(computer, command)

        await _execute_with_audit(executor, task, {"computer": computer[:100]}, data.get("command"), run)

    return {"exec.server": exec_server, "exec.computer": exec_computer}

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
