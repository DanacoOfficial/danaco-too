# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/core/test_audit_retention.py
# Responsibility:   Implements test_audit_retention.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Dziennik audytowy (kto, co, kiedy, skutek — bez treści), retencja (`python -m danaco_too.retention`) i konsola admin."""

import itertools
import json
import subprocess
import sys
import tempfile
import unittest
import uuid
from datetime import UTC, datetime
from pathlib import Path

from helpers import ROOT, Environment, require_db, system_environment

BASE_PROCESS_ENVIRONMENT = system_environment(("PATH", "HOME", "LANG", "LC_ALL"))


def run_module(s: Environment, module: str, *args: str, **env) -> subprocess.CompletedProcess:
    environment = {
        **BASE_PROCESS_ENVIRONMENT,
        "PYTHONPATH": f"{ROOT / 'services/core/src'}:{ROOT / 'packages/python'}",
        "DANACO_TOO_PG_HOST": s.database.config.pg_host, "DANACO_TOO_PG_PORT": str(s.database.config.pg_port),
        "DANACO_TOO_PG_USER": s.database.config.pg_user, "DANACO_TOO_PG_DATABASE": s.database.name,
        "PYTHONDONTWRITEBYTECODE": "1", **env,
    }  # fmt: skip
    return subprocess.run([sys.executable, "-m", module, *args], env=environment, capture_output=True, text=True, timeout=60, check=False)


@require_db
class TestAuditLog(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_every_action_has_entry_who_what_when_effect(self) -> None:
        before = self.s.database.sql("SELECT coalesce(max(id), 0) FROM audit_log", value=True)
        self.u.post("/api/conversations", {"title": "Tytuł rozmowy"})
        self.u.get("/api/conversations")
        self.u.post("/api/memory", {"kind": "long_term", "text": "SECRET-CONTENT-MEMORY"})
        self.u.put("/api/autonomy/finance", {"level": 2})  # Odmowa.
        fresh = self.s.database.sql("SELECT * FROM audit_log WHERE id > $1 ORDER BY id", before)
        self.assertEqual([(w["action"], w["result"]) for w in fresh],
                         [("conversation.create", "ok"), ("conversation.list", "ok"), ("memory.write", "ok"),
                          ("autonomy.update", "error:E_FORBIDDEN")])  # fmt: skip
        for w in fresh:
            self.assertEqual(w["actor"], f"device:{self.u.id}")
            self.assertEqual(w["plane"], "command")
            self.assertLessEqual(abs((datetime.now(UTC) - w["ts"]).total_seconds()), 60)
        self.assertEqual([w["level"] for w in fresh], ["change", "read", "change", "change"])

    def test_log_contains_no_content_or_secrets(self) -> None:
        self.u.post("/api/memory", {"kind": "long_term", "text": "SECRET-CONTENT-MEMORY-2"})
        conversation = self.u.post("/api/conversations", {"title": "SECRET-TITLE"}).json()["conversationId"]
        self.u.post(f"/api/conversations/{conversation}/messages", {"text": "SECRET-MESSAGE", "clientId": "a-1"})
        self.s.wait(lambda: len(self.u.get(f"/api/conversations/{conversation}/messages").json()["items"]) >= 2)
        self.u.post("/api/agents", {"agentType": "ogolny", "task": "SECRET-TASK", "sessionId": "a"})
        screenshot = json.dumps(self.s.database.sql("SELECT actor, plane, action, level, params_redacted::text AS p, approval_id, result, undo_token FROM audit_log"))
        for secret_items in ("SECRET-CONTENT", "SECRET-TITLE", "SECRET-MESSAGE", "SECRET-TASK", "BEGIN PRIVATE", "X-Too-Signature"):
            self.assertNotIn(secret_items, screenshot)
        message_entry = self.s.database.sql("SELECT params_redacted, params_hash FROM audit_log WHERE action = 'chat.message' ORDER BY id DESC LIMIT 1", one=True)
        self.assertEqual(message_entry["params_redacted"]["length"], len("SECRET-MESSAGE"))  # Zapisana jest tylko długość.
        self.assertEqual(len(message_entry["params_hash"]), 32)  # Zapisany jest tylko skrót.

    def test_hash_chain_is_valid_after_many_concurrent_writes(self) -> None:
        import concurrent.futures

        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            list(pool.map(lambda i: self.u.get("/api/conversations"), range(30)))
        self.assertIsNone(self.s.database.sql("SELECT audit_log_verify()", value=True))
        lines = self.s.database.sql("SELECT chain_seq, prev_hash, entry_hash FROM audit_log ORDER BY chain_seq")
        self.assertEqual([w["chain_seq"] for w in lines], list(range(1, len(lines) + 1)))
        for previous, current in itertools.pairwise(lines):
            self.assertEqual(current["prev_hash"], previous["entry_hash"])

    def test_audit_list_pagination_and_action_filter(self) -> None:
        self.u.post("/api/memory", {"kind": "process", "text": "x"})
        page = self.u.get("/api/audit?limit=2").json()["items"]
        self.assertEqual(len(page), 2)
        self.assertGreater(page[0]["id"], page[1]["id"])
        older = self.u.get(f"/api/audit?limit=2&before={page[-1]['id']}").json()["items"]
        self.assertTrue(all(w["id"] < page[-1]["id"] for w in older))
        memory = self.u.get("/api/audit?limit=50&action=memory.").json()["items"]
        self.assertTrue(memory and all(w["action"].startswith("memory.") for w in memory))
        self.assertEqual(self.u.get("/api/audit?action=a%25b").status_code, 400)
        self.assertEqual(self.u.get("/api/audit?limit=abc").status_code, 400)
        for entry in page:
            self.assertEqual(set(entry), {"id", "ts", "actor", "plane", "action", "level", "result", "conversationId", "undoable"})

    def test_permission_denial_is_audited_too(self) -> None:
        browser = self.s.device("browser")
        browser.post("/api/devices/pairing")
        entry = self.s.database.sql("SELECT result, actor FROM audit_log WHERE action = 'device.pair_start' AND result LIKE 'denied:%' ORDER BY id DESC LIMIT 1", one=True)
        self.assertEqual(entry["result"], "denied:E_FORBIDDEN")
        self.assertEqual(entry["actor"], f"device:{browser.id}")

    def test_daily_log_hash_written_outside_db(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            file = self.s.in_loop(self.s.services.audit.write_daily_digest, directory)
            self.assertIsNotNone(file)
            content = Path(file).read_text(encoding="utf-8")
            self.assertRegex(content, r"^[0-9a-f]{64}  entries=\d+  day=\d{4}-\d{2}-\d{2}\n$")
            last_hash = content.split()[0]
            self.assertIn(last_hash, {w["h"] for w in self.s.database.sql("SELECT encode(entry_hash, 'hex') AS h FROM audit_log")})


@require_db
class TestRetention(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment(retention_assistant_conversation_days=90, retention_third_party_content_days=30).start()
        cls.u = cls.s.device()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def prepare(self) -> dict[str, uuid.UUID]:
        sql = self.s.database.sql
        conversation = sql("INSERT INTO conversations (device_id) VALUES ($1) RETURNING id", uuid.UUID(self.u.id), value=True)
        for className, days in (("assistant_conversation", 120), ("assistant_conversation", 10), ("third_party_content", 40),
                           ("third_party_content", 5), ("transcript", 45)):  # fmt: skip
            sql("INSERT INTO messages (conversation_id, role, content, retention_class, created_at) VALUES ($1,'user','x',$2, now() - $3 * interval '1 day')",
                conversation, className, days)  # fmt: skip
        memory = {}
        for name, kind, creation_days, deleted_days in (("old_shortterm", "short_term", 45, None), ("fresh_shortterm", "short_term", 1, None),
                                                            ("removed_old", "long_term", 30, 40), ("removed_recently", "long_term", 30, 2),
                                                            ("longterm_to_overview", "long_term", 200, None)):  # fmt: skip
            memory[name] = sql(
                "INSERT INTO memory_items (kind, source, retention_class, content, created_at, updated_at, deleted_at)"
                " VALUES ($1,'t','c','x', now() - $2 * interval '1 day', now() - $2 * interval '1 day',"
                " CASE WHEN $3::int IS NULL THEN NULL ELSE now() - $3 * interval '1 day' END) RETURNING id",
                kind, creation_days, deleted_days, value=True,
            )  # fmt: skip
        sql("INSERT INTO request_nonces VALUES ($1, 'old-nonce-0123456789', now() - interval '1 hour')", uuid.UUID(self.u.id))
        sql("INSERT INTO request_nonces VALUES ($1, 'zywy-nonce-01234567890', now() + interval '1 hour')", uuid.UUID(self.u.id))
        sql("INSERT INTO pairing_codes (code_hash, expires_at) VALUES ('\\x01', now() - interval '3 days')")
        sql("INSERT INTO pairing_codes (code_hash, expires_at) VALUES ('\\x02', now() + interval '3 minutes')")
        sql("INSERT INTO jobs (kind, state, finished_at) VALUES ('old', 'done', now() - interval '60 days'), ('new', 'done', now() - interval '1 day'), ('hangs', 'queued', NULL)")
        # Odłożone przez reclaim_stale sprzed poprawki: bez finished_at, retencja liczy od run_at (ustalenie „reclaim_stale → deferred bez finished_at”).
        sql("INSERT INTO jobs (kind, state, run_at, created_at) VALUES ('postponed-old', 'deferred', now() - interval '60 days', now() - interval '61 days'),"
            " ('postponed-fresh', 'deferred', now() - interval '1 day', now() - interval '2 days')")  # fmt: skip
        # Outbox: zakończone wpisy starsze niż 7 dni są usuwane, oczekujące i świeże zostają (ustalenie „outbox i conversations bez retencji”).
        sql("INSERT INTO outbox (channel, payload, send_at, expires_at, state) VALUES"
            " ('notify', '{}', now() - interval '10 days', now() - interval '10 days', 'sent'),"
            " ('notify', '{}', now() - interval '10 days', now() - interval '10 days', 'expired'),"
            " ('notify', '{}', now() - interval '10 days', now() - interval '10 days', 'cancelled'),"
            " ('notify', '{}', now() - interval '1 day', now() + interval '1 hour', 'sent'),"
            " ('notify', '{}', now() - interval '10 days', now() + interval '1 hour', 'pending')")  # fmt: skip
        # Rozmowy: pusta i stara jest usuwana; stara z kosztem w model_usage (CASCADE skasowałby historię), świeża pusta i z wiadomością zostają.
        sql("INSERT INTO conversations (device_id, title, updated_at) VALUES ($1, 'empty-old', now() - interval '120 days'),"
            " ($1, 'empty-fresh', now() - interval '1 day'), ($1, 'from-cost', now() - interval '120 days')", uuid.UUID(self.u.id))  # fmt: skip
        sql("INSERT INTO model_usage (conversation_id, model_label) SELECT id, 'm' FROM conversations WHERE title = 'from-cost'")
        return memory

    def test_retention_module_deletes_after_periods_and_keeps_fresh_data(self) -> None:
        memory = self.prepare()
        attempt = run_module(self.s, "danaco_too.retention", "--dry-run")
        self.assertEqual(attempt.returncode, 0, attempt.stderr)
        numbers = json.loads(attempt.stdout)
        self.assertTrue(numbers["dry_run"])
        self.assertEqual((numbers["messages_assistant_conversation"], numbers["messages_third_party_content"], numbers["messages_transcript"]), (1, 1, 1))
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM messages WHERE role = 'user' AND content = 'x'", value=True), 5, "dry-run nic nie usuwa")

        with tempfile.TemporaryDirectory() as hash_directory:
            result = run_module(self.s, "danaco_too.retention", DANACO_TOO_AUDIT_DIGEST_DIR=hash_directory)
        self.assertEqual(result.returncode, 0, result.stderr)
        numbers = json.loads(result.stdout)
        self.assertEqual({k: numbers[k] for k in ("messages_assistant_conversation", "messages_third_party_content", "messages_transcript",
                                                 "memory_deleted", "memory_short_term", "request_nonces", "pairing_codes_expired",
                                                 "jobs_finished", "memory_long_term_review_due", "outbox_finished", "conversations_empty")},
                         {"messages_assistant_conversation": 1, "messages_third_party_content": 1, "messages_transcript": 1,
                          "memory_deleted": 1, "memory_short_term": 1, "request_nonces": 1, "pairing_codes_expired": 1,
                          "jobs_finished": 2, "memory_long_term_review_due": 1, "outbox_finished": 3, "conversations_empty": 1})
        remaining = self.s.database.sql("SELECT retention_class, count(*) AS n FROM messages WHERE content = 'x' GROUP BY 1 ORDER BY 1")
        self.assertEqual({w["retention_class"]: w["n"] for w in remaining}, {"assistant_conversation": 1, "third_party_content": 1})
        alive = {w["id"] for w in self.s.database.sql("SELECT id FROM memory_items")}
        self.assertNotIn(memory["old_shortterm"], alive)
        self.assertNotIn(memory["removed_old"], alive)
        for name in ("fresh_shortterm", "removed_recently", "longterm_to_overview"):
            self.assertIn(memory[name], alive, name)  # Pamięć długoterminowa służy tylko do przeglądu i nie jest kasowana.
        self.assertEqual(self.s.database.sql("SELECT nonce FROM request_nonces WHERE nonce LIKE '%-nonce-%'")[0]["nonce"], "zywy-nonce-01234567890")
        tasks = {w["kind"] for w in self.s.database.sql("SELECT kind FROM jobs")}
        self.assertEqual(tasks, {"new", "hangs", "postponed-fresh"})
        outbox = {(w["state"], w["age"]) for w in self.s.database.sql("SELECT state, extract(day FROM now() - send_at)::int AS age FROM outbox")}
        self.assertEqual(outbox, {("sent", 1), ("pending", 10)})
        conversations = {w["title"] for w in self.s.database.sql("SELECT title FROM conversations WHERE title IS NOT NULL")}
        self.assertEqual(conversations, {"empty-fresh", "from-cost"})
        self.assertEqual(self.s.database.sql("SELECT count(*) FROM model_usage WHERE model_label = 'm'", value=True), 1, "historia kosztów zostaje")

    def test_retention_writes_audit_entry_with_counts_and_daily_hash(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            result = run_module(self.s, "danaco_too.retention", DANACO_TOO_AUDIT_DIGEST_DIR=directory)
            self.assertEqual(result.returncode, 0, result.stderr)
            files = sorted(p.name for p in Path(directory).iterdir())
            self.assertTrue(files and all(n.startswith("audit-") and n.endswith(".sha256") for n in files), files)
        entry = self.s.database.sql("SELECT actor, plane, params_redacted FROM audit_log WHERE action = 'retention.run' ORDER BY id DESC LIMIT 1", one=True)
        self.assertEqual((entry["actor"], entry["plane"]), ("system", "system"))
        self.assertIn("messages_assistant_conversation", entry["params_redacted"])
        self.assertIsNone(self.s.database.sql("SELECT audit_log_verify()", value=True))

    def test_usage_error_and_missing_db(self) -> None:
        self.assertEqual(run_module(self.s, "danaco_too.retention", "--invalid").returncode, 2)
        without_db = subprocess.run(
            [sys.executable, "-m", "danaco_too.retention"], capture_output=True, text=True, timeout=60, check=False,
            env={**BASE_PROCESS_ENVIRONMENT, "PYTHONPATH": f"{ROOT / 'services/core/src'}:{ROOT / 'packages/python'}"},
        )  # fmt: skip
        self.assertEqual(without_db.returncode, 1)
        self.assertIn("ApiError", without_db.stderr)


@require_db
class TestAdminConsole(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Environment().start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.s.stop()

    def test_first_device_registers_with_code_from_admin_console(self) -> None:
        result = run_module(self.s, "danaco_too.admin", "pair", "--by", "danaco-official")
        self.assertEqual(result.returncode, 0, result.stderr)
        code = result.stdout.split("Kod rejestracji: ")[1].split()[0]
        self.assertEqual(len(code), 10)
        from helpers import Device

        u = Device(self.s, "windows", "danaco-official")
        self.assertEqual(u.register(code).status_code, 201)
        self.assertEqual(u.get("/api/devices").status_code, 200)
        entry = self.s.database.sql("SELECT actor, plane FROM audit_log WHERE action = 'device.pair_start' ORDER BY id DESC LIMIT 1", one=True)
        self.assertEqual((entry["actor"], entry["plane"]), ("admin:danaco-official", "system"))
        items = run_module(self.s, "danaco_too.admin", "devices")
        self.assertIn("danaco-official", items.stdout)
        self.assertNotIn(code, items.stdout)

    def test_revocation_from_console_and_chain_check(self) -> None:
        u = self.s.device()
        revocation = run_module(self.s, "danaco_too.admin", "revoke", u.id)
        self.assertEqual(revocation.returncode, 0, revocation.stderr)
        self.assertEqual(u.get("/api/devices").status_code, 403)
        check = run_module(self.s, "danaco_too.admin", "audit-verify")
        self.assertEqual((check.returncode, "poprawny" in check.stdout), (0, True))
        self.assertEqual(run_module(self.s, "danaco_too.admin", "unknown").returncode, 2)
        self.assertEqual(run_module(self.s, "danaco_too.admin", "revoke", str(uuid.uuid4())).returncode, 1)

    def test_code_does_not_reach_audit_log(self) -> None:
        result = run_module(self.s, "danaco_too.admin", "pair")
        code = result.stdout.split("Kod rejestracji: ")[1].split()[0]
        screenshot = json.dumps(self.s.database.sql("SELECT params_redacted::text AS p, result, actor FROM audit_log"))
        self.assertNotIn(code, screenshot)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
