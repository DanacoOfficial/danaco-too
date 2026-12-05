# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_executor.py
# Responsibility:   Implements test_executor.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Adapter wykonawczy (ustalenia „POST /api/queue przyjmuje exec.* bez zatwierdzenia i potwierdzenia”, „Wstrzyknięcie opcji ssh przez pole `server`”, „Odwołanie urządzenia nie anuluje zadań `queued`”): walidacja celu SSH, magazyn poświadczeń także bez sudo, audyt exec.run bez treści polecenia,
odwołany zleceniodawca nie wykonuje (mocki magazynu poświadczeń, audytu, puli i launchera — bez bazy i bez sieci)."""

import asyncio
import hashlib
import shlex
import unittest
from datetime import UTC, datetime
from typing import Any

from danaco_too import executor
from danaco_too.config import load_config
from danaco_too.credential_store import AccessRead
from danaco_too.errors import ApiError
from danaco_too.executor import (
    Executor,
    computer_ssh_argv,
    executor_handlers,
    server_ssh_argv,
    validate_server,
)
from danaco_too.privilege_broker import PrivilegeBroker

PASSPHRASE = "Secret-Password-12345"
DEVICE = "7d9a1a9e-0000-4000-8000-000000000001"
COMMAND_CONTENT = "SECRET-CONTENT-COMMANDS-987"


class FakeVault:
    def __init__(self, accesses: dict[tuple[str, str], dict[str, Any]]) -> None:
        self.accesses = accesses  # Klucz to (rodzaj, nazwa), a wartość to {"scope": …, "payload": …}.

    def _entry(self, kind: str, name: str) -> dict[str, Any]:
        entry = self.accesses.get((kind, name))
        if entry is None:
            raise ApiError("E_NOT_FOUND", "Brak aktywnego dostępu o tej nazwie w sejfie.")
        return entry

    async def active_scope(self, kind: str, name: str) -> dict[str, Any]:
        return dict(self._entry(kind, name)["scope"])

    async def read_active(self, kind: str, name: str) -> AccessRead:
        entry = self._entry(kind, name)
        return AccessRead("11111111-1111-1111-1111-111111111111", kind, name, entry["scope"], entry["payload"])

    async def mark_used(self, access_id: str) -> None:
        return None


class FakePool:
    """Klasa obsługuje tylko zapytanie o odwołanie urządzenia: słownik id na revoked_at (brak klucza oznacza nieznane urządzenie)."""

    def __init__(self, devices: dict[str, datetime | None]) -> None:
        self.devices = devices
        self.queries = 0

    async def fetchrow(self, query: str, identifier: Any) -> dict[str, Any] | None:
        self.queries += 1
        key = str(identifier)
        return {"revoked_at": self.devices[key]} if key in self.devices else None


class FakeAudit:
    def __init__(self, pool: FakePool) -> None:
        self.pool = pool
        self.entries: list[dict[str, Any]] = []

    async def record(self, actor: str, action: str, level: str, result: str, **kw: Any) -> tuple[int, None]:
        self.entries.append({"actor": actor, "action": action, "level": level, "result": result, **kw})
        return len(self.entries), None

    def exec_run(self) -> list[dict[str, Any]]:
        return [w for w in self.entries if w["action"] == "exec.run"]


class Launcher:
    def __init__(self, code: int = 0) -> None:
        self.code = code
        self.calls: list[dict[str, Any]] = []

    async def __call__(self, argv: list[str], stdin: bytes | None, env: dict[str, str], timeout_s: float):
        self.calls.append({"argv": argv, "stdin": stdin, "env": env})
        return self.code, b"output", b"", False


def task(payload: dict[str, Any], requester: str | None = f"device:{DEVICE}", number: int = 42) -> dict[str, Any]:
    return {"id": number, "payload": payload, "created_by": requester}


class ExecutorTestBase(unittest.TestCase):
    def prepare(self, accesses: dict[tuple[str, str], dict[str, Any]], devices: dict[str, datetime | None] | None = None,
                  code: int = 0) -> None:  # fmt: skip
        self.pool = FakePool({DEVICE: None} if devices is None else devices)
        self.audit = FakeAudit(self.pool)
        self.launcher = Launcher(code)
        broker = PrivilegeBroker(FakeVault(accesses), self.audit, self.launcher)  # type: ignore[arg-type]
        self.executor = Executor(broker, load_config({}))
        self.handlers = executor_handlers(self.executor)

    def execute(self, kind: str, z: dict[str, Any]) -> None:
        asyncio.run(self.handlers[kind](z))  # type: ignore[arg-type]

    def error_code(self, kind: str, z: dict[str, Any]) -> str:
        with self.assertRaises(ApiError) as context:
            self.execute(kind, z)
        return context.exception.code


SUDO_SERVER = {("server_sudo", "danaco-nexus"): {"scope": {"server": "danaco-nexus"}, "payload": {"password": PASSPHRASE}}}
SERVER_WITH_TARGET = {("server_sudo", "nexus"): {"scope": {"server": "nexus", "sshTarget": "10.0.0.5"}, "payload": {"password": PASSPHRASE}}}
COMPUTER = {("computer_tunnel", "office"): {"scope": {"host": "h.example", "user": "admin", "port": 2222, "auth": "key"},
                                           "payload": {"privateKey": "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n"}}}  # fmt: skip


class TestTargetValidation(ExecutorTestBase):
    def test_server_pattern_rejects_options_and_special_chars(self) -> None:
        for invalid in ("-oProxyCommand=x", "-p", "", " nexus", "a b", "a;b", "a$(id)", "a/b", "x" * 101, "ż", "a\nb", "@host", 5, None):
            with self.subTest(server=invalid), self.assertRaises(ApiError) as context:
                validate_server(invalid)
            self.assertEqual(context.exception.code, "E_BAD_REQUEST")
        for good in ("danaco-nexus", "srv.example.org", "a", "Srv-1", "x" * 100):
            self.assertEqual(validate_server(good), good)

    def test_target_like_ssh_option_is_rejected_before_running_with_and_without_sudo(self) -> None:
        self.prepare({("server_sudo", "-oProxyCommand=x"): {"scope": {}, "payload": {"password": PASSPHRASE}}})
        for sudo in (False, True):
            with self.subTest(sudo=sudo):
                z = task({"server": "-oProxyCommand=x", "command": ["id"], "sudo": sudo})
                self.assertEqual(self.error_code("exec.server", z), "E_BAD_REQUEST")
        self.assertEqual(self.launcher.calls, [])
        self.assertTrue(all(w["result"] == "denied:E_BAD_REQUEST" for w in self.audit.exec_run()), self.audit.exec_run())

    def test_argv_has_double_dash_before_target_and_proxy_disabled(self) -> None:
        self.prepare(SERVER_WITH_TARGET)
        self.execute("exec.server", task({"server": "nexus", "command": ["uptime", "-p"], "sudo": False}))
        argv = self.launcher.calls[0]["argv"]
        self.assertEqual(argv[-3:], ["--", "10.0.0.5", "uptime -p"])  # Cel pochodzi z zakresu magazynu poświadczeń, a polecenie jest jednym argumentem.
        self.assertIn("ProxyCommand=none", argv)
        self.assertIn("PermitLocalCommand=no", argv)
        self.assertEqual(argv.count("--"), 1)
        # To samo przy sudo; hasło tylko na stdin.
        self.prepare(SERVER_WITH_TARGET)
        self.execute("exec.server", task({"server": "nexus", "command": ["id"], "sudo": True}))
        call = self.launcher.calls[0]
        self.assertEqual(call["argv"][-3:-1], ["--", "10.0.0.5"])
        self.assertEqual(call["argv"][-1], shlex.join(["sudo", "-S", "-p", "", "id"]))
        self.assertEqual(call["stdin"], (PASSPHRASE + "\n").encode())
        self.assertNotIn(PASSPHRASE, " ".join(call["argv"]))

    def test_computer_has_double_dash_before_target(self) -> None:
        self.prepare(COMPUTER)
        self.execute("exec.computer", task({"computer": "office", "command": ["uptime"]}))
        argv = self.launcher.calls[0]["argv"]
        self.assertEqual(argv[-4:], ["2222", "--", "admin@h.example", "uptime"])
        self.assertIn("ProxyCommand=none", argv)

    def test_constant_argv_contains_security_options(self) -> None:
        for argv in (server_ssh_argv("ssh", "nexus", ["id"]), computer_ssh_argv("ssh", {"user": "a", "host": "h", "auth": "password"}, ["id"])[0]):
            self.assertEqual([argv[i + 1] for i, a in enumerate(argv) if a == "-o" and argv[i + 1].startswith(("ProxyCommand", "PermitLocalCommand"))],
                             ["ProxyCommand=none", "PermitLocalCommand=no"])  # fmt: skip
        options = executor._ssh_options(10)
        self.assertEqual(options.count("-o"), len(options) // 2)
        self.assertIn("ConnectTimeout=10", options)


class TestVaultWithoutSudo(ExecutorTestBase):
    def test_missing_server_sudo_entry_gives_error_without_running_also_without_sudo(self) -> None:
        self.prepare({})
        for sudo in (False, True):
            with self.subTest(sudo=sudo):
                z = task({"server": "unknown", "command": ["id"], "sudo": sudo})
                self.assertEqual(self.error_code("exec.server", z), "E_NOT_FOUND")
        self.assertEqual(self.launcher.calls, [])
        results = [w["result"] for w in self.audit.exec_run()]
        self.assertEqual(results, ["start", "error:E_NOT_FOUND", "start", "error:E_NOT_FOUND"])

    def test_without_sudo_with_vault_entry_executes_command_without_password(self) -> None:
        self.prepare(SUDO_SERVER)
        self.execute("exec.server", task({"server": "danaco-nexus", "command": ["uptime"]}))
        call = self.launcher.calls[0]
        self.assertIsNone(call["stdin"])
        self.assertEqual(call["argv"][-3:], ["--", "danaco-nexus", "uptime"])


class TestExecutionAudit(ExecutorTestBase):
    def test_start_and_end_without_command_content(self) -> None:
        self.prepare(SUDO_SERVER)
        command = ["echo", COMMAND_CONTENT]
        self.execute("exec.server", task({"server": "danaco-nexus", "command": command, "sudo": True}, number=77))
        entries = self.audit.exec_run()
        self.assertEqual([w["result"] for w in entries], ["start", "ok"])
        hash_value = hashlib.sha256(shlex.join(command).encode()).hexdigest()
        for entry in entries:
            self.assertEqual((entry["actor"], entry["level"], entry["plane"]), (f"device:{DEVICE}", "critical", "system"))
            self.assertEqual(entry["params"]["command_sha256"], hash_value)
            self.assertEqual(
                {k: entry["params"][k] for k in ("job", "server", "sudo")}, {"job": 77, "server": "danaco-nexus", "sudo": True}
            )
            self.assertNotIn(COMMAND_CONTENT, str(entry))
            self.assertNotIn(PASSPHRASE, str(entry))
        self.assertNotIn("exit", entries[0]["params"])
        self.assertEqual(entries[1]["params"]["exit"], 0)

    def test_computer_and_nonzero_exit_code(self) -> None:
        self.prepare(COMPUTER, code=3)
        z = task({"computer": "office", "command": ["false"]}, requester="system:scheduler")
        with self.assertRaises(RuntimeError):
            self.execute("exec.computer", z)
        entries = self.audit.exec_run()
        self.assertEqual([w["result"] for w in entries], ["start", "error:exit"])
        self.assertEqual((entries[1]["actor"], entries[1]["params"]["computer"], entries[1]["params"]["exit"]), ("system:scheduler", "office", 3))
        self.assertNotIn("sudo", entries[1]["params"])
        self.assertEqual(self.pool.queries, 0, "zleceniodawca systemowy nie podlega sprawdzeniu odwołania urządzenia")

    def test_bad_payload_is_rejected_with_audit_denied(self) -> None:
        self.prepare(SUDO_SERVER)
        for command in (None, [], "ls -la", [1], ["x"] * 51, [""]):
            with self.subTest(command=command):
                self.assertEqual(self.error_code("exec.server", task({"server": "danaco-nexus", "command": command})), "E_BAD_REQUEST")
        self.assertEqual(self.launcher.calls, [])
        self.assertEqual({w["result"] for w in self.audit.exec_run()}, {"denied:E_BAD_REQUEST"})


class TestRevokedRequester(ExecutorTestBase):
    def test_revoked_device_does_not_execute_commands(self) -> None:
        self.prepare({**SUDO_SERVER, **COMPUTER}, devices={DEVICE: datetime(2026, 10, 1, tzinfo=UTC)})
        cases = (("exec.server", {"server": "danaco-nexus", "command": [COMMAND_CONTENT]}),
                     ("exec.server", {"server": "danaco-nexus", "command": ["id"], "sudo": True}),
                     ("exec.computer", {"computer": "office", "command": ["id"]}))  # fmt: skip
        for kind, payload in cases:
            with self.subTest(kind=kind, payload=payload):
                self.assertEqual(self.error_code(kind, task(payload)), "E_DEVICE_REVOKED")
        self.assertEqual(self.launcher.calls, [], "odwołane urządzenie wykonało polecenie")
        entries = self.audit.exec_run()
        self.assertEqual({w["result"] for w in entries}, {"denied:E_DEVICE_REVOKED"})
        self.assertEqual(len(entries), len(cases))
        self.assertNotIn(COMMAND_CONTENT, str(self.audit.entries))
        self.assertEqual([w for w in self.audit.entries if w["action"] == "credential.use"], [], "sejf nie powinien wydać poświadczenia")

    def test_active_unknown_and_broken_device(self) -> None:
        self.prepare(SUDO_SERVER, devices={DEVICE: None})
        self.execute("exec.server", task({"server": "danaco-nexus", "command": ["id"]}))
        self.assertEqual(len(self.launcher.calls), 1)
        for requester in ("device:7d9a1a9e-0000-4000-8000-0000000000ff", "device:nie-uuid"):
            with self.subTest(requester=requester):
                z = task({"server": "danaco-nexus", "command": ["id"]}, requester=requester)
                self.assertEqual(self.error_code("exec.server", z), "E_UNAUTHORIZED")
        self.assertEqual(len(self.launcher.calls), 1)

    def test_task_without_requester_is_system(self) -> None:
        self.prepare(SUDO_SERVER)
        self.execute("exec.server", task({"server": "danaco-nexus", "command": ["id"]}, requester=None))
        self.assertEqual(self.audit.exec_run()[0]["actor"], "system")


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
