# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/privilege_broker.py
# Responsibility:   Implements privilege_broker.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Broker uprawnień: jedyna droga od magazynu poświadczeń („Dostępy”) do procesu wykonującego zadanie.

Zasady:
- poświadczenie wydawane jest tylko na zadeklarowany cel dozwolony dla rodzaju (na przykład `server_sudo`, następnie `exec.server`);
- sekret trafia do procesu przez stdin albo plik tymczasowy 0600 w katalogu 0700, nadpisywany zerami i kasowany po
  użyciu (także po błędzie i przekroczeniu czasu); nigdy przez argv ani zmienne środowiska;
- każde wydanie to wpis audytu `credential.use` (rodzaj, nazwa, cel — bez wartości) i `last_used_at` w magazynie poświadczeń;
- wyjście procesu jest czyszczone z wartości sekretów, zanim wróci do wywołującego.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import shutil
import tempfile
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from .audit import AuditLog
from .config import DEFAULTS, system_environment
from .constants import MIN_SECRET_LENGTH_FOR_MASK, OUTPUT_LIMIT
from .credential_store import AccessRead, Vault
from .errors import ApiError
from .redact import MASK

log = logging.getLogger("danaco_too.privilege_broker")

ALLOWED_TARGETS: dict[str, frozenset[str]] = {
    "mail_app_password": frozenset({"mail.jmap", "credential.check"}),
    "computer_tunnel": frozenset({"exec.computer", "credential.check"}),
    "server_sudo": frozenset({"exec.server", "credential.check"}),
    "session_password": frozenset({"session.unlock", "credential.check"}),
}
FILE_MARKERS = ("{key_file}", "{password_file}", "{askpass}")


@dataclass(frozen=True)
class Credential:
    """Wydane poświadczenie; repr nie pokazuje wartości."""

    id: str
    kind: str
    name: str
    scope: dict[str, Any]
    payload: dict[str, Any] = field(repr=False)


@dataclass(frozen=True)
class ProcessResult:
    code: int
    stdout: str = ""
    stderr: str = ""
    timed_out: bool = False


# (argv, stdin, env, timeout_s) na (kod, stdout, stderr, przekroczono_czas).
Launcher = Callable[[list[str], bytes | None, dict[str, str], float], Awaitable[tuple[int, bytes, bytes, bool]]]
ScopeArgv = Callable[[dict[str, Any]], tuple[list[str], dict[str, str]]]


async def run_process(argv: list[str], stdin: bytes | None, env: dict[str, str], timeout_s: float) -> tuple[int, bytes, bytes, bool]:
    process = await asyncio.create_subprocess_exec(
        *argv, stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, env=env, start_new_session=True,
    )  # fmt: skip
    try:
        output, errors = await asyncio.wait_for(process.communicate(stdin), timeout=timeout_s)
    except TimeoutError:
        with contextlib.suppress(ProcessLookupError):
            process.kill()
        with contextlib.suppress(Exception):
            await process.communicate()
        return 124, b"", b"", True
    return int(process.returncode or 0), output, errors, False


def _temp_directory() -> str:
    directory = tempfile.mkdtemp(prefix="too-dostep-", dir=tempfile.gettempdir())
    os.chmod(directory, 0o700)
    return directory


def _write_file_0600(path: str, content: bytes, mode: int = 0o600) -> None:
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
    try:
        os.write(descriptor, content)
    finally:
        os.close(descriptor)


def _remove_safely(directory: str) -> None:
    """Nadpisuje zerami i kasuje pliki tymczasowe z sekretem, potem katalog (to kasowanie aplikacji, nie operatora)."""
    for name in os.listdir(directory) if os.path.isdir(directory) else []:
        path = os.path.join(directory, name)
        with contextlib.suppress(OSError):
            size = os.path.getsize(path)
            with open(path, "r+b") as file:
                file.write(b"\x00" * size)
                file.flush()
                os.fsync(file.fileno())
        with contextlib.suppress(OSError):
            os.unlink(path)
    with contextlib.suppress(OSError):
        os.rmdir(directory)
    shutil.rmtree(directory, ignore_errors=True)


def secret_values(payload: dict[str, Any]) -> list[str]:
    """Funkcja zwraca teksty do wymazania z wyjścia: pola tekstowe payloadu (poza opisem hosta/użytkownika) i wiersze klucza."""
    result: list[str] = []
    for key in ("password", "privateKey"):
        value = payload.get(key)
        if isinstance(value, str):
            result.append(value.strip())
            if key == "privateKey":
                result.extend(w.strip() for w in value.splitlines() if len(w.strip()) >= MIN_SECRET_LENGTH_FOR_MASK)
    return sorted({w for w in result if len(w) >= MIN_SECRET_LENGTH_FOR_MASK}, key=len, reverse=True)


def clean_output(data: bytes, secrets: list[str]) -> str:
    text = data.decode("utf-8", errors="replace")
    for secret in secrets:
        text = text.replace(secret, MASK)
    return text[:OUTPUT_LIMIT]


class PrivilegeBroker:
    def __init__(
        self, vault: Vault, audit: AuditLog, launcher: Launcher | None = None, *,
        default_timeout_s: float = DEFAULTS.broker_timeout_s, fallback_path: str = DEFAULTS.fallback_path,
    ) -> None:  # fmt: skip
        self.default_timeout_s = default_timeout_s
        self.fallback_path = fallback_path
        self.vault = vault
        self.audit = audit
        self.launcher: Launcher = launcher or run_process

    async def access_scope(self, kind: str, name: str) -> dict[str, Any]:
        """Jawny zakres aktywnego dostępu (bez wartości sekretnych): potwierdza, że dostęp istnieje i nie jest odwołany."""
        return await self.vault.active_scope(kind, name)

    async def issue(self, kind: str, name: str, *, target: str, actor: str) -> Credential:
        """Funkcja zwraca poświadczenie dla procesu wykonującego zadanie (na przykład adapter poczty, sprawdzenie dostępu)."""
        params = {"kind": kind, "name": name, "purpose": target}
        if target not in ALLOWED_TARGETS.get(kind, frozenset()):
            await self.audit.record(actor, "credential.use", "change", "denied:purpose", plane="system", params=params)
            raise ApiError("E_FORBIDDEN", "Ten cel użycia nie jest dozwolony dla tego rodzaju dostępu.")
        try:
            readout: AccessRead = await self.vault.read_active(kind, name)
        except ApiError as error:
            await self.audit.record(actor, "credential.use", "change", f"error:{error.code}", plane="system", params=params)
            raise
        await self.vault.mark_used(readout.id)
        await self.audit.record(
            actor, "credential.use", "change", "ok", plane="system", params={**params, "accessId": readout.id}
        )  # fmt: skip
        return Credential(readout.id, readout.kind, readout.name, readout.scope, readout.payload)

    async def execute(
        self, kind: str, name: str, argv: list[str] | ScopeArgv, *, target: str, actor: str,
        stdin_field: str | None = None, timeout_s: float | None = None, env: dict[str, str] | None = None,
    ) -> ProcessResult:  # fmt: skip
        """Uruchamia proces z poświadczeniem.

        `argv` to lista albo funkcja (zakres dostępu), która zwraca (argv, env) — wtedy argumenty zależą od jawnego zakresu dostępu.
        Znaczniki w argv i wartościach env to: `{key_file}` (klucz SSH, 0600), `{password_file}` (hasło, 0600) i `{askpass}`
        (skrypt SSH_ASKPASS 0700 czytający hasło z pliku obok). `stdin_field` oznacza pole payloadu podane na stdin (+ nowy wiersz).
        """
        timeout_s = self.default_timeout_s if timeout_s is None else timeout_s
        credential = await self.issue(kind, name, target=target, actor=actor)
        if callable(argv):
            argv, scope_env = argv(credential.scope)
            env = {**(env or {}), **scope_env}
        payload = credential.payload
        secrets = secret_values(payload)
        directory: str | None = None
        try:
            substitutions: dict[str, str] = {}
            used = [z for z in FILE_MARKERS if any(z in element for element in [*argv, *(env or {}).values()])]
            if used:
                directory = _temp_directory()
                if "{key_file}" in used:
                    path = os.path.join(directory, "key")
                    _write_file_0600(path, str(payload["privateKey"]).encode())
                    substitutions["{key_file}"] = path
                if "{password_file}" in used or "{askpass}" in used:
                    path = os.path.join(directory, "password")
                    _write_file_0600(path, str(payload["password"]).encode())
                    substitutions["{password_file}"] = path
                if "{askpass}" in used:
                    script = os.path.join(directory, "askpass.sh")
                    _write_file_0600(script, b'#!/bin/sh\nexec cat "$(dirname "$0")/haslo"\n', 0o700)
                    substitutions["{askpass}"] = script

            def substitute(text: str) -> str:
                for marker, value in substitutions.items():
                    text = text.replace(marker, value)
                return text

            environment = {"PATH": system_environment(("PATH",)).get("PATH", self.fallback_path), "LANG": "C.UTF-8", **{k: substitute(v) for k, v in (env or {}).items()}}
            stdin = (str(payload[stdin_field]) + "\n").encode() if stdin_field else None
            code, output, errors, time = await self.launcher([substitute(a) for a in argv], stdin, environment, timeout_s)
            return ProcessResult(code, clean_output(output, secrets), clean_output(errors, secrets), time)
        finally:
            if directory is not None:
                _remove_safely(directory)

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
