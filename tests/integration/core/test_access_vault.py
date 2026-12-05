# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/core/test_access_vault.py
# Responsibility:   Implements test_access_vault.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Moduł „Dostępy” na prawdziwej bazie: API (lista, dodanie z potwierdzeniem, odwołanie, sprawdzenie), szyfrowanie w bazie,
audyt bez wartości, broker, adapter poczty z sejfu, adapter wykonawczy — z atrapami JMAP i SSH."""

import base64
import tempfile
import unittest
import uuid
from pathlib import Path
from typing import Any

import httpx
from danaco_too import access_vault
from danaco_too.executor import Executor
from danaco_too.integrations.wiring import build_integrations
from helpers import Environment, require_db

SUDO_PASSPHRASE = "sudo-Password-Test-9876"
MAIL_PASSPHRASE = "mail-Password-App-5555"
PASSWORD_SSH = "ssh-Password-Test-4242"


class ProcessStub:
    """Zastępuje uruchamianie procesów: zapisuje wywołania i odpowiada wg reguł (bez prawdziwego ssh)."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.answers: list[tuple[int, bytes, bytes, bool]] = []

    async def __call__(self, argv, stdin, env, timeout_s):
        self.calls.append({"argv": list(argv), "stdin": stdin, "env": dict(env)})
        return self.answers.pop(0) if self.answers else (0, b"", b"", False)


def jmap_stub(password: str, user: str = "dnaharnowicz", seen: list[str] | None = None) -> httpx.MockTransport:
    def handler(task: httpx.Request) -> httpx.Response:
        header = task.headers.get("authorization", "")
        if seen is not None:
            seen.append(header)
        if header != "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode():
            return httpx.Response(401, json={"type": "unauthorized"})
        return httpx.Response(200, json={"primaryAccounts": {"urn:ietf:params:jmap:mail": "a1"}, "apiUrl": "http://x/api"})

    return httpx.MockTransport(handler)


@require_db
class TestAccessesApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.directory = tempfile.TemporaryDirectory()
        cls.key_file = Path(cls.directory.name) / "access_vault.key"
        cls.key_file.write_text(access_vault.new_key_b64() + "\n", encoding="ascii")
        cls.s = Environment(credentials_key_file=str(cls.key_file)).start(model_mode="off")
        cls.u = cls.s.device("android")
        cls.stub = ProcessStub()
        cls.s.services.broker.launcher = cls.stub

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()
        cls.directory.cleanup()

    def setUp(self) -> None:
        self.s.database.sql("DELETE FROM credentials")
        self.stub.calls.clear()
        self.stub.answers.clear()
        self.s.services.checker.jmap_transport = None

    # --- narzędzia ---------------------------------------------------------------------------------------------

    def add(self, kind: str, name: str, secret: dict[str, Any], u=None, confirm: bool = True, **overrides: Any):
        u = u or self.u
        body: dict[str, Any] = {"kind": kind, "name": name, "secret": secret, **overrides}
        if confirm:
            body["confirmation"] = u.key.confirmation(u.id, "access.add", body)
        return u.post("/api/credentials", body)

    def add_sudo(self, name: str = "danaco-nexus", password: str = SUDO_PASSPHRASE) -> dict[str, Any]:
        answer = self.add("server_sudo", name, {"password": password})
        self.assertEqual(answer.status_code, 201, answer.text)
        return answer.json()

    def audit_entries(self) -> list[dict[str, Any]]:
        return self.s.database.sql(
            "SELECT action, level, result, params_redacted::text AS p FROM audit_log"
            " WHERE action LIKE 'access.%' OR action = 'credential.use' ORDER BY id"
        )

    # --- lista i dodanie ---------------------------------------------------------------------------------------

    def test_empty_list_is_200(self) -> None:
        answer = self.u.get("/api/credentials")
        self.assertEqual((answer.status_code, answer.json()), (200, {"items": []}))

    def test_addition_without_confirmation_is_rejected(self) -> None:
        answer = self.add("server_sudo", "danaco-nexus", {"password": SUDO_PASSPHRASE}, confirm=False)
        self.assertEqual((answer.status_code, answer.json()["code"]), (403, "E_CONFIRMATION_REQUIRED"))
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM credentials", value=True), 0)
        self.assertIn("error:E_CONFIRMATION_REQUIRED", [w["result"] for w in self.audit_entries()])
        self.assertNotIn(SUDO_PASSPHRASE, answer.text)

    def test_confirmation_from_other_body_is_rejected(self) -> None:
        body = {"kind": "server_sudo", "name": "danaco-nexus", "secret": {"password": SUDO_PASSPHRASE}}
        body["confirmation"] = self.u.key.confirmation(self.u.id, "access.add", {**body, "name": "other"})
        answer = self.u.post("/api/credentials", body)
        self.assertEqual((answer.status_code, answer.json()["code"]), (403, "E_CONFIRMATION_REQUIRED"))

    def test_addition_with_confirmation_saves_encrypted_and_returns_no_values(self) -> None:
        answer = self.add("server_sudo", "danaco-nexus", {"password": SUDO_PASSPHRASE})
        self.assertEqual(answer.status_code, 201, answer.text)
        description = answer.json()
        self.assertEqual((description["kind"], description["name"], description["state"], description["scope"]), ("server_sudo", "danaco-nexus", "active", {"server": "danaco-nexus"}))
        self.assertNotIn(SUDO_PASSPHRASE, answer.text)
        line = self.s.database.sql("SELECT encrypted_payload, scope::text AS scope FROM credentials WHERE id = $1", uuid.UUID(description["id"]), one=True)
        self.assertNotIn(SUDO_PASSPHRASE.encode(), bytes(line["encrypted_payload"]))
        self.assertNotIn(SUDO_PASSPHRASE, line["scope"])
        items = self.u.get("/api/credentials")
        self.assertNotIn(SUDO_PASSPHRASE, items.text)
        self.assertEqual([x["id"] for x in items.json()["items"]], [description["id"]])

    def test_audit_has_critical_addition_without_values(self) -> None:
        description = self.add_sudo()
        # dziennik audytu is_active tylko do dopisywania i wspólny dla testów klasy — wybieramy wpis tego dodania po id dostępu
        addition = [w for w in self.audit_entries() if w["action"] == "access.add" and description["id"] in (w["p"] or "")]
        self.assertEqual([(w["level"], w["result"]) for w in addition], [("critical", "ok")])
        self.assertIn('"confirmMethod": "biometric"', addition[0]["p"])
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM audit_log WHERE params_redacted::text LIKE '%' || $1 || '%'", SUDO_PASSPHRASE, value=True), 0)

    def test_duplicate_active_access_is_conflict(self) -> None:
        self.add_sudo()
        answer = self.add("server_sudo", "danaco-nexus", {"password": "other-password-1"})
        self.assertEqual((answer.status_code, answer.json()["code"]), (409, "E_CONFLICT"))

    def test_bad_data_does_not_reveal_values(self) -> None:
        answer = self.add("computer_tunnel", "computer", {"host": "-oProxyCommand=" + PASSWORD_SSH, "user": "admin", "password": PASSWORD_SSH})
        self.assertEqual((answer.status_code, answer.json()["code"]), (400, "E_BAD_REQUEST"))
        self.assertNotIn(PASSWORD_SSH, answer.text)
        unknown = self.add("vault_czegos", "x", {"password": PASSWORD_SSH})
        self.assertEqual(unknown.status_code, 400)

    def test_browser_has_no_access_to_module(self) -> None:
        browser = self.s.device("browser")
        self.assertEqual(browser.get("/api/credentials").status_code, 403)
        self.assertEqual(self.add("server_sudo", "x", {"password": SUDO_PASSPHRASE}, u=browser).status_code, 403)
        self.assertEqual(browser.delete(f"/api/credentials/{uuid.uuid4()}").status_code, 403)

    # --- odwołanie ---------------------------------------------------------------------------------------------

    def test_revocation_is_immediate_and_irreversible(self) -> None:
        description = self.add_sudo()
        answer = self.u.delete(f"/api/credentials/{description['id']}")
        self.assertEqual((answer.status_code, answer.json()["state"]), (200, "revoked"))
        line = self.s.database.sql("SELECT revoked_at, encrypted_payload FROM credentials WHERE id = $1", uuid.UUID(description["id"]), one=True)
        self.assertIsNotNone(line["revoked_at"])
        self.assertEqual(bytes(line["encrypted_payload"]), b"")
        check = self.u.post(f"/api/credentials/{description['id']}/verify")
        self.assertEqual((check.status_code, check.json()["code"]), (409, "E_CREDENTIAL_REVOKED"))
        self.assertEqual(self._issue_code(), "E_CREDENTIAL_REVOKED")
        repeated_items = self.u.delete(f"/api/credentials/{description['id']}")  # idempotentne
        self.assertEqual((repeated_items.status_code, repeated_items.json()["state"]), (200, "revoked"))
        self.assertEqual(self.u.delete(f"/api/credentials/{uuid.uuid4()}").status_code, 404)
        self.assertEqual(self.u.delete("/api/credentials/nie-uuid").status_code, 404)

    def _issue_code(self) -> str:
        async def work() -> str:
            try:
                await self.s.services.broker.issue("server_sudo", "danaco-nexus", target="exec.server", actor="system:test")
            except Exception as error:  # noqa: BLE001
                return getattr(error, "code", type(error).__name__)
            return "issued"

        return self.s.in_loop(work)

    def test_after_revocation_same_name_can_be_added_again(self) -> None:
        description = self.add_sudo()
        self.u.delete(f"/api/credentials/{description['id']}")
        self.add_sudo(password="new-password-sudo-2")
        states = sorted(x["state"] for x in self.u.get("/api/credentials").json()["items"])
        self.assertEqual(states, ["active", "revoked"])

    # --- sprawdzanie -------------------------------------------------------------------------------------------

    def test_sudo_check_via_ssh_with_password_from_vault(self) -> None:
        description = self.add_sudo()
        self.stub.answers += [(1, b"", b"sudo: a password is required", False), (0, b"", b"", False)]
        answer = self.u.post(f"/api/credentials/{description['id']}/verify")
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual((answer.json()["ok"], answer.json()["mode"]), (True, "sudo_password"))
        first, second = self.stub.calls
        self.assertEqual(first["argv"][-3:], ["--", "danaco-nexus", "sudo -n true"])  # `--` przed celem
        self.assertEqual(first["argv"][0], "ssh")
        self.assertIsNone(first["stdin"])
        self.assertEqual(second["stdin"], (SUDO_PASSPHRASE + "\n").encode())
        self.assertNotIn(SUDO_PASSPHRASE, " ".join(second["argv"]) + "".join(second["env"].values()))
        self.assertIsNotNone(self.s.database.sql("SELECT last_used_at FROM credentials WHERE id = $1", uuid.UUID(description["id"]), one=True)["last_used_at"])
        self.assertEqual(self.u.get("/api/credentials").json()["items"][0]["lastUsedAt"][-1], "Z")

    def test_sudo_check_without_password_and_errors(self) -> None:
        description = self.add_sudo()
        self.stub.answers += [(0, b"", b"", False)]
        self.assertEqual(self.u.post(f"/api/credentials/{description['id']}/verify").json()["mode"], "sudo_nopasswd")
        self.stub.answers += [(255, b"", b"ssh: connect refused", False)]
        result = self.u.post(f"/api/credentials/{description['id']}/verify").json()
        self.assertEqual((result["ok"], result["reason"], result["mode"]), (False, "ssh_failed", "failed"))
        self.stub.answers += [(1, b"", b"", False), (1, b"", b"Sorry, try again.", False)]
        self.assertEqual(self.u.post(f"/api/credentials/{description['id']}/verify").json()["reason"], "sudo_failed")
        self.stub.answers += [(124, b"", b"", True)]
        self.assertEqual(self.u.post(f"/api/credentials/{description['id']}/verify").json()["reason"], "timeout")

    def test_tunnel_check_with_key_via_temp_file(self) -> None:
        header = "-----BEGIN " + "OPENSSH PRIVATE" + " KEY-----"  # złożone, by nie wyglądało jak prawdziwy klucz
        key = f"{header}\nAAAAtestowyklucz1234567890\n-----END OPENSSH PRIVATE KEY-----\n"
        answer = self.add("computer_tunnel", "computer", {"host": "computer.example.net", "user": "admin", "privateKey": key})
        self.assertEqual(answer.status_code, 201, answer.text)
        self.assertEqual(answer.json()["scope"], {"host": "computer.example.net", "user": "admin", "port": 22, "auth": "key"})
        self.assertNotIn("AAAAtestowyklucz", answer.text)
        id_ = answer.json()["id"]
        self.assertEqual(self.u.post(f"/api/credentials/{id_}/verify").json()["mode"], "ssh")
        argv = self.stub.calls[0]["argv"]
        self.assertIn("admin@computer.example.net", argv)
        self.assertNotIn("PRIVATE KEY", " ".join(argv))
        self.stub.answers += [(255, b"", b"", False)]
        self.assertEqual(self.u.post(f"/api/credentials/{id_}/verify").json()["reason"], "ssh_failed")

    def test_jmap_mail_check_good_and_bad_password(self) -> None:
        description = self.add("mail_app_password", "dnaharnowicz", {"password": MAIL_PASSPHRASE}).json()
        self.s.services.checker.jmap_transport = jmap_stub(MAIL_PASSPHRASE)
        good_items = self.u.post(f"/api/credentials/{description['id']}/verify").json()
        self.assertEqual((good_items["ok"], good_items["mode"]), (True, "jmap"))
        self.s.services.checker.jmap_transport = jmap_stub("other-password-mail")
        invalid = self.u.post(f"/api/credentials/{description['id']}/verify").json()
        self.assertEqual((invalid["ok"], invalid["reason"]), (False, "auth_failed"))
        self.assertNotIn(MAIL_PASSPHRASE, str(invalid))

    def test_session_password_check_and_check_audit(self) -> None:
        description = self.add("session_password", "danaco-too", {"password": "session-Password-77777"}).json()
        self.assertEqual(self.u.post(f"/api/credentials/{description['id']}/verify").json()["mode"], "stored")
        actions = [(w["action"], w["result"]) for w in self.audit_entries()]
        self.assertIn(("access.check", "ok"), actions)
        self.assertIn(("credential.use", "ok"), actions)
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM audit_log WHERE params_redacted::text LIKE '%session-Password%'", value=True), 0)

    def test_check_of_unknown_access(self) -> None:
        self.assertEqual(self.u.post(f"/api/credentials/{uuid.uuid4()}/verify").status_code, 404)

    # --- adapter poczty z sejfu --------------------------------------------------------------------------------

    def test_mail_adapter_takes_password_from_vault_fallback_is_mail_env(self) -> None:
        from dataclasses import replace

        from danaco_too.integrations.settings import load_settings

        fallback_settings = load_settings({})
        fallback_settings = replace(fallback_settings, mailboxes=tuple(replace(m, password="mail-env-password") for m in fallback_settings.mailboxes))

        def build_integrations_with_password(stub_password: str):
            return build_integrations(
                self.s.services.pool, self.s.services.queue, self.s.services.audit, self.s.services.config, settings=fallback_settings,
                broker=self.s.services.broker, jmap_transport=jmap_stub(stub_password),
            )  # fmt: skip

        # nic w sejfie: zapas z ustawień (mail.env) — logowanie działa tylko z hasłem z mail.env
        self.s.in_loop(login_check_with(build_integrations_with_password("mail-env-password")))
        # hasło w sejfie ma pierwszeństwo: serwer akceptuje wyłącznie hasło z sejfu
        self.add("mail_app_password", "dnaharnowicz", {"password": MAIL_PASSPHRASE})
        self.s.in_loop(login_check_with(build_integrations_with_password(MAIL_PASSPHRASE)))

    def test_revoked_mail_access_does_not_return_to_mail_env(self) -> None:
        description = self.add("mail_app_password", "dnaharnowicz", {"password": MAIL_PASSPHRASE}).json()
        self.u.delete(f"/api/credentials/{description['id']}")
        integrations = build_integrations(
            self.s.services.pool, self.s.services.queue, self.s.services.audit, self.s.services.config, broker=self.s.services.broker,
            jmap_transport=jmap_stub("anything"),
        )

        async def attempt() -> str:
            try:
                await integrations.mail.jmap_factory("dnaharnowicz")
            except Exception as error:  # noqa: BLE001
                return getattr(error, "code", type(error).__name__)
            return "brak błędu"

        self.assertEqual(self.s.in_loop(attempt), "E_CREDENTIAL_REVOKED")

    # --- adapter wykonawczy ------------------------------------------------------------------------------------

    def test_executor_sudo_on_server_via_broker(self) -> None:
        self.add_sudo()
        executor = Executor(self.s.services.broker, self.s.services.config)

        async def work():
            return await executor.on_server("danaco-nexus", ["systemctl", "is-active", "danaco-too"], sudo=True)

        result = self.s.in_loop(work)
        self.assertEqual(result.code, 0)
        call = self.stub.calls[0]
        self.assertEqual(call["argv"][-3:], ["--", "danaco-nexus", "sudo -S -p '' systemctl is-active danaco-too"])
        self.assertEqual(call["stdin"], (SUDO_PASSPHRASE + "\n").encode())

    def test_executor_without_sudo_requires_vault_entry_and_valid_server_name(self) -> None:
        executor = Executor(self.s.services.broker, self.s.services.config)

        def error_code(server: str, sudo: bool) -> str:
            async def work() -> str:
                try:
                    await executor.on_server(server, ["true"], sudo=sudo)
                except Exception as error:  # noqa: BLE001
                    return getattr(error, "code", type(error).__name__)
                return "brak błędu"

            return self.s.in_loop(work)

        self.assertEqual(error_code("danaco-nexus", False), "E_NOT_FOUND")  # brak wpisu server_sudo także bez sudo
        self.assertEqual(error_code("-oProxyCommand=x", False), "E_BAD_REQUEST")
        self.assertEqual(error_code("-oProxyCommand=x", True), "E_BAD_REQUEST")
        self.assertEqual(self.stub.calls, [])
        description = self.add_sudo()
        self.assertEqual(error_code("danaco-nexus", False), "brak błędu")
        self.assertEqual(self.stub.calls[0]["argv"][-3:], ["--", "danaco-nexus", "true"])
        self.assertIsNone(self.stub.calls[0]["stdin"])
        self.assertEqual(self.s.in_loop(lambda: self.s.services.vault.active_scope("server_sudo", "danaco-nexus")), {"server": "danaco-nexus"})
        self.u.delete(f"/api/credentials/{description['id']}")
        self.assertEqual(error_code("danaco-nexus", False), "E_CREDENTIAL_REVOKED")

    def test_executor_without_access_and_on_computer(self) -> None:
        executor = Executor(self.s.services.broker, self.s.services.config)

        async def missing():
            try:
                await executor.on_computer("nonexistent", ["true"])
            except Exception as error:  # noqa: BLE001
                return getattr(error, "code", "?")

        self.assertEqual(self.s.in_loop(missing), "E_NOT_FOUND")
        self.add("computer_tunnel", "computer", {"host": "h.example", "user": "admin", "password": PASSWORD_SSH, "port": 2200})

        async def is_active():
            return await executor.on_computer("computer", ["uptime"])

        self.assertEqual(self.s.in_loop(is_active).code, 0)
        call = self.stub.calls[-1]
        self.assertEqual(call["env"]["SSH_ASKPASS_REQUIRE"], "force")
        self.assertIn("2200", call["argv"])
        self.assertNotIn(PASSWORD_SSH, " ".join(call["argv"]) + "".join(call["env"].values()))


def login_check_with(integrations):
    async def work() -> None:
        client = await integrations.mail.jmap_factory("dnaharnowicz")
        await client.check_login()  # 401 → JmapError, gdyby użyto hasła z mail.env zamiast z sejfu
        await client.close()

    return work


@require_db
class TestVaultWithoutKey(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(credentials_key_file="/nonexistent/directory/access_vault.key").start(model_mode="off")
        cls.u = cls.s.device("android")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_list_works_and_addition_returns_503_without_saving(self) -> None:
        self.assertEqual(self.u.get("/api/credentials").status_code, 200)
        body = {"kind": "server_sudo", "name": "danaco-nexus", "secret": {"password": SUDO_PASSPHRASE}}
        body["confirmation"] = self.u.key.confirmation(self.u.id, "access.add", body)
        answer = self.u.post("/api/credentials", body)
        self.assertEqual((answer.status_code, answer.json()["code"]), (503, "E_CREDENTIAL_KEY_UNAVAILABLE"))
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM credentials", value=True), 0)
        self.assertNotIn(SUDO_PASSPHRASE, answer.text)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
