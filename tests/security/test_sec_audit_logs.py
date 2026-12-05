# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/security/test_sec_audit_logs.py
# Responsibility:   Implements test_sec_audit_logs.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""SEC08 (łańcuch skrótów audytu), audyt bez treści, wyciek sekretów w dziennikach."""

import asyncio
import json
import re
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest import mock

from helpers import ROOT, Environment, require_db
from known_issues import known_issue

# Wartości wyglądają jak sekrety (sztuczne, złożone w czasie testu) — nie są prawdziwymi kluczami.
SECRETS = [
    "sk" + "-ant-" + "api03-" + "A1b2C3d4E5f6G7h8I9j0",
    "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4",
    "AKIA" + "ABCDEFGHIJKLMNOP",
    "Bearer " + "eyJhbGciOiJFZERTQSJ9.abcdefghijklmnop.qrstuvwxyz0123",
    "-----BEGIN " + "PRIVATE KEY-----",
]
PRIVATE_CONTENT = "Spotkanie z klientem Kowalskim w sprawie rozwodu, PESEL 80010112345, konto 12 3456 7890"


@require_db
class TestAuditLogIntegrity(unittest.TestCase):
    """Każdy test na świeżej bazie: naruszenie łańcucha jest nieodwracalne (to właśnie dowodzi poprawności weryfikatora)."""

    def setUp(self) -> None:
        self.s = Environment().start()
        self.u = self.s.device()
        for i in range(6):
            self.u.post("/api/memory", {"kind": "short_term", "text": f"wpis {i}"})
        self.ids = [w["id"] for w in self.s.database.sql("SELECT id FROM audit_log ORDER BY id")]
        self.assertIsNone(self.s.database.sql("SELECT audit_log_verify()", value=True))

    def tearDown(self) -> None:
        self.s.stop()

    def _violation(self, command: str, index: int) -> None:
        self.s.database.sql("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_delete")
        try:
            self.s.database.sql(command, self.ids[index])
        finally:
            self.s.database.sql("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_delete")

    def test_result_change_is_detected(self) -> None:
        self._violation("UPDATE audit_log SET result = 'ok-fałszywe' WHERE id = $1", 2)
        self.assertEqual(self.s.database.sql("SELECT audit_log_verify()", value=True), self.ids[2])

    def test_actor_change_is_detected(self) -> None:
        self._violation("UPDATE audit_log SET actor = 'device:obcy' WHERE id = $1", 3)
        self.assertEqual(self.s.database.sql("SELECT audit_log_verify()", value=True), self.ids[3])

    def test_entry_time_change_is_detected(self) -> None:
        self._violation("UPDATE audit_log SET ts = ts - interval '3 days' WHERE id = $1", 4)
        self.assertIsNotNone(self.s.database.sql("SELECT audit_log_verify()", value=True), "zmiana znacznika czasu niewykryta")

    def test_app_does_not_change_log_with_plain_sql(self) -> None:
        import asyncpg

        for command in ("UPDATE audit_log SET result = 'x'", "DELETE FROM audit_log WHERE id > 0", "TRUNCATE audit_log"):
            with self.subTest(command=command), self.assertRaises(asyncpg.PostgresError):
                self.s.database.sql(command)

    def test_deleting_row_from_middle_breaks_chain(self) -> None:
        self.s.database.sql("ALTER TABLE audit_log DISABLE TRIGGER USER")
        try:
            self.s.database.sql("DELETE FROM audit_log WHERE id = $1", self.ids[4])
            result = self.s.database.sql("SELECT audit_log_verify()", value=True)
        finally:
            self.s.database.sql("ALTER TABLE audit_log ENABLE TRIGGER USER")
        self.assertIsNotNone(result, "usunięcie wiersza ze środka łańcucha nie zostało wykryte")

    def test_daily_hash_detects_tail_truncation(self) -> None:
        """Obcięcie końca dziennika nie zrywa łańcucha — wykrywa je dopiero skrót dobowy zapisany poza bazą."""
        directory = tempfile.mkdtemp(prefix="too-skrot-")
        file = asyncio.run(self._hash(directory))
        saved = Path(file).read_text(encoding="utf-8")
        self.s.database.sql("ALTER TABLE audit_log DISABLE TRIGGER USER")
        try:
            self.s.database.sql("DELETE FROM audit_log WHERE id = $1", self.ids[-1])
        finally:
            self.s.database.sql("ALTER TABLE audit_log ENABLE TRIGGER USER")
        last = self.s.database.sql("SELECT encode(entry_hash, 'hex') AS h FROM audit_log ORDER BY chain_seq DESC LIMIT 1", one=True)["h"]
        self.assertNotIn(last, saved, "skrót dobowy nie rozpoznaje obciętego ogona dziennika")

    async def _hash(self, directory: str) -> str:
        import asyncpg
        from danaco_too.audit import AuditLog

        pool = await asyncpg.create_pool(**self.s.database.config.pg_connection(), min_size=1, max_size=1)
        try:
            return str(await AuditLog(pool).write_daily_digest(directory))
        finally:
            await pool.close()


@require_db
class TestAuditWithoutContent(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_all_write_paths_leave_no_content_or_secrets_in_audit(self) -> None:
        conversation = self.u.post("/api/conversations", {"title": PRIVATE_CONTENT}).json()["conversationId"]
        self.u.post(f"/api/conversations/{conversation}/messages", {"text": PRIVATE_CONTENT + " " + SECRETS[0], "clientId": "c1"})
        self.u.post("/api/memory", {"kind": "long_term", "text": PRIVATE_CONTENT, "source": SECRETS[1]})
        self.u.post("/api/queue", {"kind": "test.zadanie", "title": PRIVATE_CONTENT, "payload": {"text": PRIVATE_CONTENT,
                    "token": SECRETS[3], "key": SECRETS[2], "note": SECRETS[4]}})  # fmt: skip
        self.u.post("/api/agents", {"agentType": "rozpoznanie", "task": PRIVATE_CONTENT + SECRETS[0], "description": SECRETS[3]})
        self.s.in_loop(self.s.services.conversations.wait_idle)
        entries = self.s.database.sql("SELECT actor, action, result, params_redacted::text AS p, params_hash FROM audit_log")
        self.assertGreater(len(entries), 5)
        screenshot = json.dumps([{k: (bytes(v).hex() if isinstance(v, bytes | memoryview) else v) for k, v in w.items()} for w in entries],
                           ensure_ascii=False, default=str)  # fmt: skip
        for fragment in ("Kowalskim", "rozwodu", "80010112345", "3456 7890", "api03", "A1b2C3d4", "BEGIN", "ABCDEFGHIJKLMNOP", "eyJhbGci"):
            self.assertNotIn(fragment, screenshot, f"fragment treści/sekretu „{fragment}” w dzienniku audytowym")

    def test_audit_list_via_api_contains_no_content(self) -> None:
        answer = self.u.get("/api/audit?limit=200").json()
        self.assertNotIn("Kowalskim", json.dumps(answer, ensure_ascii=False))
        for element in answer["items"]:
            self.assertFalse({"params", "params_redacted", "text", "content"} & set(element), element)

    def test_redaction_covers_contract_content_fields(self) -> None:
        """Każde pole kontraktu niosące treść (text, transcript, audio, summary, task...) jest na liście redakcji."""
        from danaco_too.redact import CONTENT_KEYS, redact

        contract = json.loads((ROOT / "contracts" / "schemas" / "contract.json").read_text(encoding="utf-8"))
        names: set[str] = set()

        def collect(value: object) -> None:
            if isinstance(value, dict):
                for key, element in value.items():
                    names.add(str(key))
                    collect(element)
            elif isinstance(value, list):
                for element in value:
                    collect(element)
                    if isinstance(element, dict) and isinstance(element.get("name"), str):
                        names.add(element["name"])

        collect(contract["types"])
        candidates = {p for p in names if re.fullmatch(r"(?i)(text|transcript|audio|summary|body|content|message|prompt|task)", p)}
        missing = {p for p in candidates if p.lower() not in CONTENT_KEYS}
        self.assertEqual(missing, set(), f"pola kontraktu z treścią bez redakcji: {missing}")
        self.assertEqual(redact({"Text": "secret"})["Text"], "[treść: 6]")

    @known_issue("ERROR-C6-03", "Redakcja audytu nie zna kluczy `draft`, `reply`, `subject`, `snippet`, `query`, `q`: wartość z tych pól "
                              "(szkic odpowiedzi, temat, fraza wyszukiwania) trafiłaby do params_redacted bez maski.")  # fmt: skip
    def test_redaction_covers_channel_fields(self) -> None:
        from danaco_too.redact import redact

        result = redact({"draft": PRIVATE_CONTENT, "reply": PRIVATE_CONTENT, "subject": PRIVATE_CONTENT,
                          "snippet": PRIVATE_CONTENT, "query": PRIVATE_CONTENT, "q": PRIVATE_CONTENT})  # fmt: skip
        self.assertNotIn("Kowalskim", json.dumps(result, ensure_ascii=False))

    def test_redaction_masks_secrets_in_free_text(self) -> None:
        from danaco_too.redact import mask_secrets

        for secret in SECRETS:
            with self.subTest(secret=secret[:12]):
                self.assertNotIn(secret[8:], mask_secrets(f"klucz: {secret} koniec"))

    @known_issue("ERROR-C6-04", "mask_secrets nie zna wzorców: tokeny Stripe (sk_live_), Slack (xox*-), JWT, Google (AIza…), "
                              "hasła w URL (user:pass@host) — trafiłyby do dziennika bez maski.")  # fmt: skip
    def test_redaction_masks_additional_secret_kinds(self) -> None:
        from danaco_too.redact import mask_secrets

        samples = ["sk_live_" + "4eC39HqLyjWDarjtT1zdp7dc", "xoxb-" + "123456789012-1234567890123-AbCdEfGhIjKlMnOpQrStUvWx",
                  "AIza" + "SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q", "postgres://admin:" + "Tajne123haslo@db.example:5432/too",
                  "eyJhbGciOiJIUzI1NiJ9" + ".eyJzdWIiOiIxMjM0NTY3ODkwIn0." + "dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"]  # fmt: skip
        unmasked = [p[:10] for p in samples if p[10:30] in mask_secrets(f"x {p} y")]
        self.assertEqual(unmasked, [])


@require_db
class TestSecretLeakInLogs(unittest.TestCase):
    """Prawdziwy proces rdzenia z poziomem DEBUG: treść wiadomości, klucze, kody i podpisy nie mogą trafić do dziennika."""

    def test_debug_log_contains_no_content_keys_codes_or_signatures(self) -> None:
        import sys

        sys.path.insert(0, str(ROOT / "tools"))
        from server_probe import HttpClient, ProbeServer

        code = "ZLYKOD0000"
        with ProbeServer(model_scenario="welcome", log_level="DEBUG") as server:
            client = server.client("android")
            conversation = client.post("/api/conversations", {"title": "x"}).json()["conversationId"]
            client.post(f"/api/conversations/{conversation}/messages", {"text": PRIVATE_CONTENT + " " + SECRETS[0], "clientId": "c1"})
            client.post("/api/memory", {"kind": "long_term", "text": PRIVATE_CONTENT})
            client.post("/api/queue", {"kind": "test.zadanie", "payload": {"text": PRIVATE_CONTENT}})
            invalid = client.http.get("/api/status", headers={"X-Too-Device": client.id, "X-Too-Timestamp": "1", "X-Too-Nonce": "n" * 20,
                                                       "X-Too-Signature": "SEKRETNYPODPIS0123456789"})  # fmt: skip
            self.assertEqual(invalid.status_code, 401)
            HttpClient(server.address, "android", "foreign").register(code)
            for _ in range(60):
                if server.database.sql("SELECT 1 FROM audit_log WHERE action = 'model.call'"):
                    break
                time.sleep(0.1)
            log = server.log()
            key_b64 = client.key.public_b64
        self.assertGreater(len(log), 100, "pusty dziennik — test nic nie sprawdza")
        for fragment in ("Kowalskim", "rozwodu", "80010112345", "api03", "A1b2C3d4", "SEKRETNYPODPIS", code, key_b64):
            self.assertNotIn(fragment, log, f"„{fragment[:12]}…” w dzienniku technicznym rdzenia")
        for line in log.splitlines():
            if line.strip():
                self.assertIsInstance(json.loads(line), dict, f"wiersz dziennika nie jest JSON: {line[:80]}")
        self.assertEqual(uuid.UUID(client.id).version, 4)

    @known_issue("ERROR-C6-11", "ws.py:191-192: zwykłe zamknięcie gniazda przez klienta (WebSocketDisconnect) trafia do dziennika jako ERROR "
                              "(„błąd gniazda WebSocket”) — szum alarmowy: 70 wpisów ERROR na ~70 normalnych rozłączeń w pomiarze.")  # fmt: skip
    def test_normal_socket_disconnect_is_not_an_error_in_log(self) -> None:
        import sys

        sys.path.insert(0, str(ROOT / "tools"))
        from server_probe import ProbeServer
        from websockets.sync.client import connect

        with ProbeServer(model_scenario=None, log_level="INFO") as server:
            client = server.client("android")
            for _ in range(5):
                with connect(server.address.replace("http", "ws") + "/ws", max_size=None) as socket:
                    challenge = json.loads(socket.recv(timeout=5))
                    from danaco_too import auth

                    signature = client.key.sign(auth.challenge_text(challenge["payload"]["nonce"], client.id))
                    socket.send(json.dumps({"type": "auth.response", "id": str(uuid.uuid4()), "sessionId": "system", "status": "ok",
                                             "payload": {"deviceId": client.id, "signature": signature}, "timestamp": "2026-10-14T00:00:00.000Z"}))  # fmt: skip
                    self.assertEqual(json.loads(socket.recv(timeout=5))["type"], "stream.ready")
            time.sleep(0.5)
            errors = [w for w in server.log().splitlines() if '"level": "ERROR"' in w]
        self.assertEqual(errors, [], f"{len(errors)} wpisów ERROR po normalnych rozłączeniach")

    def test_search_phrase_from_request_address_does_not_reach_log(self) -> None:
        import sys

        sys.path.insert(0, str(ROOT / "tools"))
        from server_probe import ProbeServer

        with ProbeServer(model_scenario=None, log_level="INFO") as server:
            client = server.client("android")
            self.assertEqual(client.get("/api/memory/search?q=PESEL123").status_code, 200)
            log = server.log()
        self.assertGreater(len(log), 50)
        self.assertNotIn("PESEL123", log, "fraza wyszukiwania w dzienniku technicznym")


class TestUvicornAccessLog(unittest.TestCase):
    """Ustalenie „uvicorn.access zapisuje query string”: uvicorn.access zapisywałby cel żądania z zapytaniem (GET /api/memory/search?q=PESEL123), więc jest wyłączony."""

    def test_core_starts_uvicorn_without_access_log(self) -> None:
        import uvicorn
        from danaco_too import __main__ as main

        calls: list[dict] = []
        with (
            mock.patch.object(uvicorn, "run", lambda app, **kw: calls.append(kw)),
            mock.patch.object(main, "configure_logging", lambda level: None),
        ):
            main.main()
        self.assertEqual(len(calls), 1)
        self.assertIs(calls[0]["access_log"], False, "uvicorn.run bez access_log=False zapisuje query string w dzienniku")
        self.assertIsNone(calls[0]["log_config"])


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
