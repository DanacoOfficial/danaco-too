# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_credential_store.py
# Responsibility:   Implements test_credential_store.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy jednostkowe modułu „Dostępy”: szyfrowanie, rodzaje, potwierdzenie krytyczne, broker (bez bazy, z mockami)."""

import asyncio
import os
import stat
import tempfile
import time
import unittest
from pathlib import Path
from typing import Any

from danaco_too import auth, credential_store, policy
from danaco_too.credential_store import AccessRead, Cipher
from danaco_too.errors import ApiError
from danaco_too.executor import computer_ssh_argv, server_ssh_argv
from danaco_too.models import Device
from danaco_too.privilege_broker import PrivilegeBroker, clean_output, secret_values
from danaco_too.redact import redact

PASSPHRASE = "Secret-Password-12345"
KEY_HEADER = "-----BEGIN " + "OPENSSH PRIVATE" + " KEY-----"  # Złożone, by nie wyglądało jak prawdziwy klucz.
SSH_KEY = f"{KEY_HEADER}\nAAAAB3NzaC1yc2EAAAADAQABAAABAQ\n-----END OPENSSH PRIVATE KEY-----\n"


def error_code(fn, *args) -> str:
    with unittest.TestCase().assertRaises(ApiError) as context:
        fn(*args)
    return context.exception.code


class TestEncryption(unittest.TestCase):
    def test_encrypted_value_has_no_plaintext_and_round_trips(self) -> None:
        s = Cipher(os.urandom(32))
        blob = s.encrypt({"password": PASSPHRASE}, b"aad")
        self.assertNotIn(PASSPHRASE.encode(), blob)
        self.assertEqual(s.decrypt(blob, b"aad"), {"password": PASSPHRASE})
        self.assertNotEqual(blob, s.encrypt({"password": PASSPHRASE}, b"aad"))  # Nonce jest losowy.

    def test_aad_binds_value_to_row(self) -> None:
        s = Cipher(os.urandom(32))
        blob = s.encrypt({"password": PASSPHRASE}, credential_store.aad_data("id1", "server_sudo", "a"))
        self.assertEqual(error_code(s.decrypt, blob, credential_store.aad_data("id2", "server_sudo", "a")), "E_CREDENTIAL_KEY_UNAVAILABLE")

    def test_wrong_key_and_corrupted_blob(self) -> None:
        blob = Cipher(os.urandom(32)).encrypt({"password": PASSPHRASE}, b"x")
        self.assertEqual(error_code(Cipher(os.urandom(32)).decrypt, blob, b"x"), "E_CREDENTIAL_KEY_UNAVAILABLE")
        self.assertEqual(error_code(Cipher(os.urandom(32)).decrypt, b"\x01abc", b"x"), "E_CREDENTIAL_KEY_UNAVAILABLE")
        self.assertEqual(error_code(Cipher(os.urandom(32)).decrypt, b"", b"x"), "E_CREDENTIAL_KEY_UNAVAILABLE")

    def test_loading_key_from_file(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "credentials.key"
            file.write_text(credential_store.new_key_b64() + "\n", encoding="ascii")
            self.assertEqual(len(credential_store.load_key(file)), 32)
            file.write_text("to-nie-jest-klucz\n", encoding="ascii")
            self.assertEqual(error_code(credential_store.load_key, file), "E_CREDENTIAL_KEY_UNAVAILABLE")
            self.assertEqual(error_code(credential_store.load_key, Path(directory) / "none"), "E_CREDENTIAL_KEY_UNAVAILABLE")

    def test_key_error_does_not_contain_file_content(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "k"
            file.write_text("SEKRETNA-ZAWARTOSC-PLIKU\n", encoding="ascii")
            with self.assertRaises(ApiError) as context:
                credential_store.load_key(file)
            self.assertNotIn("SECRET", context.exception.message)
            self.assertNotIn("SECRET", repr(context.exception.__cause__))


class TestKinds(unittest.TestCase):
    def test_all_kinds_from_order(self) -> None:
        self.assertEqual(set(credential_store.KINDS), {"mail_app_password", "computer_tunnel", "server_sudo", "session_password"})

    def test_mail_scope_is_mailbox(self) -> None:
        payload, scope = credential_store.KINDS["mail_app_password"].validate("dnaharnowicz-com", {"password": PASSPHRASE})
        self.assertEqual((scope, payload["user"]), ({"mailbox": "dnaharnowicz-com"}, "dnaharnowicz-com"))

    def test_tunnel_key_or_password_exactly_one(self) -> None:
        validate = credential_store.KINDS["computer_tunnel"].validate
        base = {"host": "computer.example.net", "user": "admin"}
        _, scope = validate("computer", {**base, "privateKey": SSH_KEY})
        self.assertEqual((scope["auth"], scope["port"]), ("key", 22))
        self.assertEqual(validate("computer", {**base, "password": PASSPHRASE, "port": 2222})[1]["auth"], "password")
        self.assertEqual(error_code(validate, "computer", base), "E_BAD_REQUEST")
        self.assertEqual(error_code(validate, "computer", {**base, "password": PASSPHRASE, "privateKey": SSH_KEY}), "E_BAD_REQUEST")
        self.assertEqual(error_code(validate, "computer", {**base, "privateKey": "nie klucz"}), "E_BAD_REQUEST")

    def test_tunnel_rejects_ssh_option_injection(self) -> None:
        validate = credential_store.KINDS["computer_tunnel"].validate
        for host in ("-oProxyCommand=x", "a b", "host;rm"):
            with self.subTest(host=host):
                self.assertEqual(error_code(validate, "k", {"host": host, "user": "admin", "password": PASSPHRASE}), "E_BAD_REQUEST")
        self.assertEqual(error_code(validate, "k", {"host": "h.example", "user": "-x", "password": PASSPHRASE}), "E_BAD_REQUEST")
        self.assertEqual(error_code(validate, "k", {"host": "h.example", "user": "a", "password": PASSPHRASE, "port": 70000}), "E_BAD_REQUEST")

    def test_sudo_server_from_name_and_ssh_target(self) -> None:
        validate = credential_store.KINDS["server_sudo"].validate
        self.assertEqual(validate("danaco-nexus", {"password": PASSPHRASE})[1], {"server": "danaco-nexus"})
        self.assertEqual(validate("danaco-nexus", {"password": PASSPHRASE, "sshTarget": "nexus.lan"})[1],
                         {"server": "danaco-nexus", "sshTarget": "nexus.lan"})  # fmt: skip
        self.assertEqual(error_code(validate, "danaco-nexus", {"password": PASSPHRASE, "server": "other"}), "E_BAD_REQUEST")

    def test_unknown_fields_and_empty_passwords_are_rejected_without_value_in_message(self) -> None:
        with self.assertRaises(ApiError) as context:
            credential_store.KINDS["session_password"].validate("session", {"password": PASSPHRASE, "other": PASSPHRASE})
        self.assertIn("secret.other", context.exception.message)
        self.assertNotIn(PASSPHRASE, context.exception.message)
        self.assertEqual(error_code(credential_store.KINDS["session_password"].validate, "s", {"password": ""}), "E_BAD_REQUEST")
        self.assertEqual(error_code(credential_store.KINDS["session_password"].validate, "s", "text"), "E_BAD_REQUEST")

    def test_access_description_has_no_values(self) -> None:
        line = {"id": "x", "kind": "server_sudo", "name": "n", "scope": {"server": "n"}, "revoked_at": None,
                  "created_at": None, "last_used_at": None, "encrypted_payload": b"SECRET"}  # fmt: skip
        description = credential_store.access_description(line)
        self.assertNotIn("encrypted_payload", description)
        self.assertEqual((description["state"], description["scope"]), ("active", {"server": "n"}))


def device(key: auth.DeviceKey, level: str = "full") -> Device:
    return Device(id="dev-1", type="android", name="n", level=level, role="none", public_key=key.public_b64)


class TestCriticalConfirmation(unittest.TestCase):
    def setUp(self) -> None:
        self.key = auth.DeviceKey()
        self.device = device(self.key)
        self.body: dict[str, Any] = {"kind": "server_sudo", "name": "danaco-nexus", "secret": {"password": PASSPHRASE}}

    def signed(self, **changes: Any) -> dict[str, Any]:
        return {**self.body, "confirmation": self.key.confirmation(self.device.id, "access.add", self.body, **changes)}

    def test_module_actions_have_levels_from_plan(self) -> None:
        self.assertEqual(policy.action_level("access.add"), "critical")
        for action in ("access.list", "access.revoke", "access.check"):
            self.assertIn(policy.action_level(action), ("read", "change"))
        for action in ("access.list", "access.add", "access.revoke", "access.check"):
            with self.subTest(action=action), self.assertRaises(ApiError):
                policy.authorize(device(self.key, "browser"), action)

    def test_valid_confirmation_returns_method(self) -> None:
        self.assertEqual(policy.require_confirmation(self.device, "access.add", self.signed()), "biometric")
        self.assertEqual(policy.require_confirmation(self.device, "access.add", self.signed(method="device_password")),
                         "device_password")  # fmt: skip

    def test_missing_confirmation_or_wrong_method(self) -> None:
        self.assertEqual(error_code(policy.require_confirmation, self.device, "access.add", self.body), "E_CONFIRMATION_REQUIRED")
        invalid = self.signed()
        invalid["confirmation"]["method"] = "sms"
        self.assertEqual(error_code(policy.require_confirmation, self.device, "access.add", invalid), "E_CONFIRMATION_REQUIRED")
        invalid["confirmation"] = "tak"
        self.assertEqual(error_code(policy.require_confirmation, self.device, "access.add", invalid), "E_CONFIRMATION_REQUIRED")

    def test_confirmation_does_not_work_for_other_content_or_other_action(self) -> None:
        body = self.signed()
        body["secret"] = {"password": "other"}
        self.assertEqual(error_code(policy.require_confirmation, self.device, "access.add", body), "E_CONFIRMATION_REQUIRED")
        self.assertEqual(error_code(auth.verify_confirmation, self.key.public_b64, self.device.id, "access.revoke",
                                   self.signed(), 120), "E_CONFIRMATION_REQUIRED")  # fmt: skip
        self.assertEqual(error_code(auth.verify_confirmation, self.key.public_b64, "other-device", "access.add",
                                   self.signed(), 120), "E_CONFIRMATION_REQUIRED")  # fmt: skip

    def test_stale_and_foreign_confirmation(self) -> None:
        old = self.signed(time=int(time.time()) - 3600)
        self.assertEqual(error_code(policy.require_confirmation, self.device, "access.add", old), "E_CONFIRMATION_REQUIRED")
        foreign = {**self.body, "confirmation": auth.DeviceKey().confirmation(self.device.id, "access.add", self.body)}
        self.assertEqual(error_code(policy.require_confirmation, self.device, "access.add", foreign), "E_CONFIRMATION_REQUIRED")

    def test_non_critical_action_does_not_require_confirmation(self) -> None:
        self.assertEqual(policy.require_confirmation(self.device, "access.list", {}), "none")

    def test_body_hash_ignores_confirmation_field_and_key_order(self) -> None:
        a = auth.confirmation_body_hash({"b": 1, "a": {"y": 2, "x": "ż"}})
        b = auth.confirmation_body_hash({"a": {"x": "ż", "y": 2}, "b": 1, "confirmation": {"signature": "x"}})
        self.assertEqual(a, b)


class TestRedaction(unittest.TestCase):
    def test_secrets_and_confirmation_never_reach_audit(self) -> None:
        result = redact({"secret": {"password": PASSPHRASE}, "privateKey": SSH_KEY, "passphrase": "x", "confirmation": {"signature": "s"},
                          "kind": "server_sudo", "password": PASSPHRASE})  # fmt: skip
        self.assertNotIn(PASSPHRASE, str(result))
        self.assertNotIn("PRIVATE KEY", str(result))
        self.assertEqual(result["kind"], "server_sudo")


class FakeVault:
    """Mock magazynu poświadczeń (bez bazy): zwraca odszyfrowany dostęp albo błąd, liczy oznaczenia użycia."""

    def __init__(self, accesses_: dict[tuple[str, str], AccessRead | str]) -> None:
        self.accesses = accesses_
        self.usage: list[str] = []

    async def read_active(self, kind: str, name: str) -> AccessRead:
        value = self.accesses.get((kind, name))
        if value is None:
            raise ApiError("E_NOT_FOUND")
        if isinstance(value, str):
            raise ApiError(value)
        return value

    async def mark_used(self, access_id: str) -> None:
        self.usage.append(access_id)


class FakeAudit:
    def __init__(self) -> None:
        self.entries: list[dict[str, Any]] = []

    async def record(self, actor: str, action: str, level: str, result: str, **kw: Any) -> tuple[int, None]:
        self.entries.append({"actor": actor, "action": action, "level": level, "result": result, **kw})
        return len(self.entries), None


def readout(kind: str, name: str, payload: dict[str, Any], scope: dict[str, Any] | None = None) -> AccessRead:
    return AccessRead("11111111-1111-1111-1111-111111111111", kind, name, scope or {}, payload)


class TestBroker(unittest.TestCase):
    def broker(self, accesses_: dict, launcher) -> tuple[PrivilegeBroker, FakeVault, FakeAudit]:
        vault, audit = FakeVault(accesses_), FakeAudit()
        return PrivilegeBroker(vault, audit, launcher), vault, audit  # type: ignore[arg-type]

    def test_issue_records_use_and_audit_without_values(self) -> None:
        broker, vault, audit = self.broker({("server_sudo", "s"): readout("server_sudo", "s", {"password": PASSPHRASE})}, None)
        cred = asyncio.run(broker.issue("server_sudo", "s", target="exec.server", actor="system:test"))
        self.assertEqual(cred.payload["password"], PASSPHRASE)
        self.assertEqual(vault.usage, ["11111111-1111-1111-1111-111111111111"])
        self.assertEqual((audit.entries[0]["action"], audit.entries[0]["result"]), ("credential.use", "ok"))
        self.assertNotIn(PASSPHRASE, str(audit.entries))
        self.assertNotIn(PASSPHRASE, repr(cred))

    def test_target_outside_list_is_rejected_and_audited(self) -> None:
        broker, vault, audit = self.broker({("server_sudo", "s"): readout("server_sudo", "s", {"password": PASSPHRASE})}, None)
        with self.assertRaises(ApiError) as context:
            asyncio.run(broker.issue("server_sudo", "s", target="mail.jmap", actor="system:test"))
        self.assertEqual(context.exception.code, "E_FORBIDDEN")
        self.assertEqual((vault.usage, audit.entries[0]["result"]), ([], "denied:purpose"))

    def test_missing_and_revoked_access(self) -> None:
        broker, _, audit = self.broker({("session_password", "x"): "E_CREDENTIAL_REVOKED"}, None)
        for name, code in (("x", "E_CREDENTIAL_REVOKED"), ("none", "E_NOT_FOUND")):
            with self.subTest(name=name), self.assertRaises(ApiError) as context:
                asyncio.run(broker.issue("session_password", name, target="session.unlock", actor="a"))
            self.assertEqual(context.exception.code, code)
        self.assertEqual([w["result"] for w in audit.entries], ["error:E_CREDENTIAL_REVOKED", "error:E_NOT_FOUND"])

    def test_secret_on_stdin_not_in_argv_or_env(self) -> None:
        calls: list[dict[str, Any]] = []

        async def launcher(argv, stdin, env, timeout_s):
            calls.append({"argv": argv, "stdin": stdin, "env": env})
            return 0, b"ok\n", b"", False

        broker, _, _ = self.broker({("server_sudo", "s"): readout("server_sudo", "s", {"password": PASSPHRASE})}, launcher)
        result = asyncio.run(broker.execute("server_sudo", "s", ["ssh", "s", "sudo", "-S", "true"], target="exec.server", actor="a",
                                           stdin_field="password"))  # fmt: skip
        self.assertEqual(result.code, 0)
        self.assertEqual(calls[0]["stdin"], (PASSPHRASE + "\n").encode())
        self.assertNotIn(PASSPHRASE, " ".join(calls[0]["argv"]))
        self.assertNotIn(PASSPHRASE, "".join(calls[0]["env"].values()))

    def test_ssh_key_in_0600_file_deleted_after_use(self) -> None:
        state: dict[str, Any] = {}

        async def launcher(argv, stdin, env, timeout_s):
            path = argv[argv.index("-i") + 1]
            state["path"] = path
            state["mode"] = stat.S_IMODE(os.stat(path).st_mode)
            state["directory_mode"] = stat.S_IMODE(os.stat(os.path.dirname(path)).st_mode)
            state["content"] = Path(path).read_text()
            state["argv"], state["env"] = argv, env
            return 255, b"", b"Permission denied: " + SSH_KEY.encode(), False

        scope = {"host": "h.example", "user": "admin", "port": 22, "auth": "key"}
        broker, _, _ = self.broker({("computer_tunnel", "k"): readout("computer_tunnel", "k", {"privateKey": SSH_KEY}, scope)},
                                   launcher)  # fmt: skip
        result = asyncio.run(broker.execute("computer_tunnel", "k", lambda z: computer_ssh_argv("ssh", z, ["true"]),
                                           target="credential.check", actor="a"))  # fmt: skip
        self.assertEqual((state["mode"], state["directory_mode"], state["content"]), (0o600, 0o700, SSH_KEY))
        self.assertFalse(os.path.exists(state["path"]))
        self.assertFalse(os.path.exists(os.path.dirname(state["path"])))
        self.assertNotIn("PRIVATE KEY", " ".join(state["argv"]))
        self.assertNotIn("AAAAB3NzaC1yc2EAAAADAQABAAABAQ", result.stderr)  # Wyjście jest oczyszczone.
        self.assertIn("[ukryto]", result.stderr)

    def test_ssh_password_via_askpass_in_file_not_in_env(self) -> None:
        state: dict[str, Any] = {}

        async def launcher(argv, stdin, env, timeout_s):
            askpass = env["SSH_ASKPASS"]
            state["askpass_mode"] = stat.S_IMODE(os.stat(askpass).st_mode)
            state["password_mode"] = stat.S_IMODE(os.stat(os.path.join(os.path.dirname(askpass), "password")).st_mode)
            state["password"] = Path(os.path.dirname(askpass), "password").read_text()
            state["env"], state["path"] = env, askpass
            return 0, b"", b"", False

        scope = {"host": "h.example", "user": "admin", "port": 2222, "auth": "password"}
        broker, _, _ = self.broker({("computer_tunnel", "k"): readout("computer_tunnel", "k", {"password": PASSPHRASE}, scope)}, launcher)
        asyncio.run(broker.execute("computer_tunnel", "k", lambda z: computer_ssh_argv("ssh", z, ["true"]),
                                   target="exec.computer", actor="a"))  # fmt: skip
        self.assertEqual((state["askpass_mode"], state["password_mode"], state["password"]), (0o700, 0o600, PASSPHRASE))
        self.assertNotIn(PASSPHRASE, "".join(state["env"].values()))
        self.assertEqual(state["env"]["SSH_ASKPASS_REQUIRE"], "force")
        self.assertFalse(os.path.exists(state["path"]))

    def test_temp_file_is_deleted_also_after_process_error(self) -> None:
        paths: list[str] = []

        async def launcher(argv, stdin, env, timeout_s):
            paths.append(argv[argv.index("-i") + 1])
            raise RuntimeError("awaria uruchomienia")

        scope = {"host": "h.example", "user": "admin", "port": 22, "auth": "key"}
        broker, _, _ = self.broker({("computer_tunnel", "k"): readout("computer_tunnel", "k", {"privateKey": SSH_KEY}, scope)},
                                   launcher)  # fmt: skip
        with self.assertRaises(RuntimeError):
            asyncio.run(broker.execute("computer_tunnel", "k", lambda z: computer_ssh_argv("ssh", z, ["true"]),
                                       target="exec.computer", actor="a"))  # fmt: skip
        self.assertFalse(os.path.exists(paths[0]))

    def test_output_sanitization(self) -> None:
        secrets = secret_values({"password": PASSPHRASE})
        self.assertEqual(clean_output(f"blad {PASSPHRASE} koniec".encode(), secrets), "blad [ukryto] koniec")
        self.assertEqual(len(clean_output(b"x" * 10_000, [])), 4000)

    def test_server_ssh_argv_does_not_interpret_command_as_option(self) -> None:
        argv = server_ssh_argv("ssh", "danaco-nexus", ["sudo", "-n", "true"])
        self.assertEqual(argv[-3:], ["--", "danaco-nexus", "sudo -n true"])  # `--` przed celem: cel nie bywa opcją ssh.
        self.assertIn("BatchMode=yes", argv)
        self.assertEqual(argv.count("--"), 1)

    def test_computer_ssh_argv_has_double_dash_before_target_and_proxy_disabled(self) -> None:
        for authentication in ("key", "password"):
            with self.subTest(auth=authentication):
                scope = {"host": "h.example", "user": "admin", "port": 2222, "auth": authentication}
                argv, _ = computer_ssh_argv("ssh", scope, ["uptime", "-p"])
                self.assertEqual(argv[argv.index("-p") + 1 :], ["2222", "--", "admin@h.example", "uptime -p"])
                self.assertIn("ProxyCommand=none", argv)
                self.assertIn("PermitLocalCommand=no", argv)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
