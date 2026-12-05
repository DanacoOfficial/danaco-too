# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_sql_schema.py
# Responsibility:   Implements test_sql_schema.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Kontrola statyczna migracji SQL (bez uruchamiania bazy): numeracja, idempotencja, tabele i zabezpieczenia audytu."""

import re
import unittest
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[3] / "databases" / "migrations"
FILES = sorted(p for p in MIGRATIONS.glob("[0-9][0-9][0-9]_*.sql") if not p.name.endswith(".down.sql"))
CONTENT = "\n".join(p.read_text(encoding="utf-8") for p in FILES)
REQUIRED_TABLES = [
    "audit_log", "devices", "pairing_codes", "request_nonces", "conversations", "messages", "model_usage",
    "memory_items", "jobs", "outbox", "schema_migrations", "decisions", "autonomy_settings",
    "credentials",
]  # fmt: skip


class TestSqlMigrations(unittest.TestCase):
    def test_numbering_ascending_without_repeats(self) -> None:
        # Luki są dozwolone: numery 0007–0009 nie są używane.
        numbers = [int(p.name[:3]) for p in FILES]
        self.assertEqual(numbers, sorted(set(numbers)))
        self.assertEqual(numbers[:6], [1, 2, 3, 4, 5, 6])

    def test_every_migration_has_rollback_file(self) -> None:
        for file in FILES:
            self.assertTrue(file.with_name(file.name[:-4] + ".down.sql").is_file(), file.name)

    def test_all_tables_exist(self) -> None:
        for table in REQUIRED_TABLES:
            self.assertRegex(CONTENT, rf"CREATE TABLE IF NOT EXISTS {table}\b", table)

    def test_migrations_are_idempotent(self) -> None:
        """Nie może być żadnego gołego CREATE TABLE/INDEX/FUNCTION/TRIGGER — każde jest z IF NOT EXISTS, OR REPLACE albo poprzedzone DROP."""
        for file in FILES:
            content = file.read_text(encoding="utf-8")
            for line in content.splitlines():
                clean = line.strip().upper()
                if clean.startswith(("CREATE TABLE ", "CREATE INDEX ", "CREATE UNIQUE INDEX ", "CREATE EXTENSION ")):
                    self.assertIn("IF NOT EXISTS", clean, f"{file.name}: {line}")
                if clean.startswith(("CREATE FUNCTION ", "CREATE VIEW ")):
                    self.fail(f"{file.name}: użyj CREATE OR REPLACE: {line}")
                if clean.startswith("CREATE TRIGGER "):
                    name = re.match(r"CREATE TRIGGER (\w+)", line.strip(), re.IGNORECASE).group(1)
                    self.assertRegex(content, rf"DROP TRIGGER IF EXISTS {name}\b", f"{file.name}: {name}")

    def test_markers_are_known(self) -> None:
        self.assertEqual(set(re.findall(r"\{\{(\w+)\}\}", CONTENT)), {"VECTOR_DIM", "DEFAULT_AUTONOMY"})

    def test_audit_has_fields_from_plan(self) -> None:
        block = re.search(r"CREATE TABLE IF NOT EXISTS audit_log \((.*?)\n\);", CONTENT, re.DOTALL)
        self.assertIsNotNone(block)
        for field in (
            "ts", "actor", "plane", "action", "level", "params_hash", "params_redacted",
            "approval_id", "result", "undo_token", "conversation_id", "prev_hash",
        ):  # fmt: skip
            self.assertRegex(block.group(1), rf"\b{field}\b", field)
        # Żadnej kolumny na treść wiadomości (kolumna zaczyna wiersz definicji).
        self.assertNotRegex(block.group(1), r"(?m)^\s+(content|body|text|message|payload)\s")

    def test_audit_does_not_allow_update_delete(self) -> None:
        self.assertIn("BEFORE UPDATE OR DELETE ON audit_log", CONTENT)
        self.assertIn("BEFORE TRUNCATE ON audit_log", CONTENT)

    def test_memory_uses_pgvector_with_dimension_parameter(self) -> None:
        self.assertIn("CREATE EXTENSION IF NOT EXISTS vector", CONTENT)
        self.assertIn("vector({{VECTOR_DIM}})", CONTENT)

    def test_migration_013_send_columns_and_task_backfill(self) -> None:
        file = MIGRATIONS / "013_queue_mail_reliability.sql"
        content = file.read_text(encoding="utf-8")
        self.assertIn(file, FILES)
        self.assertRegex(content, r"ALTER TABLE mail_drafts ADD COLUMN IF NOT EXISTS sending_started_at timestamptz;")
        self.assertRegex(content, r"ALTER TABLE mail_drafts ADD COLUMN IF NOT EXISTS message_id_header text;")
        self.assertRegex(content, r"UPDATE jobs SET finished_at = coalesce\(decided_at, run_at, created_at\)")
        code = "\n".join(w for w in content.splitlines() if not w.lstrip().startswith("--"))
        self.assertNotIn("CHECK", code, "stany szkicu (CHECK) opisuje kontrakt — migracja ich nie zmienia")
        down_sql = file.with_name("013_queue_mail_reliability.down.sql").read_text(encoding="utf-8")
        for column in ("sending_started_at", "message_id_header"):
            self.assertRegex(down_sql, rf"DROP COLUMN IF EXISTS {column}\b")

    def test_queue_has_states_and_attempts(self) -> None:
        for fragment in ("max_attempts", "run_at", "locked_by", "'pending_approval'", "'deferred'"):
            self.assertIn(fragment, CONTENT)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
