# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/core/test_migrations.py
# Responsibility:   Implements test_migrations.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Migracje na żywym PostgreSQL 18 + pgvector: stosowanie, idempotencja, suma kontrolna, powrót, wymiar wektora, audyt."""

import asyncio
import itertools
import unittest
from pathlib import Path

import asyncpg
from danaco_too import migrate
from helpers import TestDatabase, require_db

MIGRATIONS = Path(__file__).resolve().parents[3] / "databases" / "migrations"


@require_db
class TestMigrations(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.database = TestDatabase()
        cls.config = cls.database.create(with_migrations=False)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.database.remove()

    def _execute(self, coroutine_factory):
        async def work():
            connection = await asyncpg.connect(**self.config.pg_connection())
            try:
                return await coroutine_factory(connection)
            finally:
                await connection.close()

        return asyncio.run(work())

    def test_01_applies_all_migrations_and_registers_checksums(self) -> None:
        fresh = self._execute(lambda p: migrate.migrate_up(p, self.config))
        expected = [migrate.version(p) for p in migrate.migration_list(MIGRATIONS)]
        self.assertEqual(fresh, expected)
        self.assertGreaterEqual(len(fresh), 6)
        lines = self.database.sql("SELECT version, checksum FROM schema_migrations ORDER BY version")
        self.assertEqual([w["version"] for w in lines], expected)
        self.assertTrue(all(len(w["checksum"]) == 64 for w in lines))

    def test_02_rerun_changes_nothing(self) -> None:
        self.assertEqual(self._execute(lambda p: migrate.migrate_up(p, self.config)), [])

    def test_03_every_sql_file_is_idempotent_when_run_manually(self) -> None:
        for file in migrate.migration_list(MIGRATIONS):
            content = migrate.sql_after_substitution(file.read_text(encoding="utf-8"), self.config)
            with self.subTest(file=file.name):
                self._execute(lambda p, t=content: p.execute(t))

    def test_04_change_of_applied_migration_is_detected(self) -> None:
        self.database.sql("UPDATE schema_migrations SET checksum = 'changed' WHERE version LIKE '003\\_%'")
        with self.assertRaises(migrate.MigrationError):
            self._execute(lambda p: migrate.migrate_up(p, self.config))
        self.database.sql("UPDATE schema_migrations SET checksum = NULL WHERE version LIKE '003\\_%'")  # NULL oznacza jeszcze nieznaną sumę.
        self._execute(lambda p: migrate.migrate_up(p, self.config))

    def test_04b_registry_is_reconciled_after_file_rename(self) -> None:
        """Wpis z dawną nazwą pliku (ten sam numer i ta sama suma) dostaje nową nazwę bez ponownego stosowania."""
        self.database.sql("UPDATE schema_migrations SET version = '004_queue' WHERE version = '004_queue'")
        self.assertEqual(self._execute(lambda p: migrate.migrate_up(p, self.config)), [])
        versions = [w["version"] for w in self.database.sql("SELECT version FROM schema_migrations WHERE version LIKE '004\\_%'")]
        self.assertEqual(versions, ["004_queue"])

    def test_04c_rename_with_different_checksum_is_rejected(self) -> None:
        self.database.sql("UPDATE schema_migrations SET version = '004_queue', checksum = 'other' WHERE version = '004_queue'")
        with self.assertRaises(migrate.MigrationError):
            self._execute(lambda p: migrate.migrate_up(p, self.config))
        self.database.sql("UPDATE schema_migrations SET version = '004_queue', checksum = NULL WHERE version = '004_queue'")
        self.assertEqual(self._execute(lambda p: migrate.migrate_up(p, self.config)), [])

    def test_05_vector_tables_and_hnsw_index_exist(self) -> None:
        tables = {w["tablename"] for w in self.database.sql("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")}
        self.assertTrue({"devices", "pairing_codes", "request_nonces", "conversations", "messages", "model_usage",
                         "memory_items", "jobs", "outbox", "audit_log", "decisions", "autonomy_settings"} <= tables)  # fmt: skip
        dimension = self.database.sql(
            "SELECT atttypmod FROM pg_attribute WHERE attrelid = 'memory_items'::regclass AND attname = 'embedding'",
            value=True,
        )
        self.assertEqual(dimension, 1024)
        indexes = {w["indexname"] for w in self.database.sql("SELECT indexname FROM pg_indexes WHERE tablename = 'memory_items'")}
        self.assertIn("memory_items_embedding_idx", indexes)
        self.assertEqual(self.database.sql("SELECT extversion FROM pg_extension WHERE extname = 'vector'", value=True)[:3], "0.8")

    def test_06_autonomy_categories_and_default_level(self) -> None:
        settings = {w["category"]: w for w in self.database.sql("SELECT * FROM autonomy_settings")}
        # Migracja 014: model nie działa samodzielnie, więc poziom i górna granica wynoszą 0 w każdej kategorii.
        self.assertEqual(settings["*"]["level"], 0)
        for category in ("clients_legal", "finance", "commitments", "one_time_codes", "spam", "unknown_sender", "work_admin"):
            self.assertEqual(settings[category]["locked_max_level"], 0, category)

    def test_07_audit_append_only_and_hash_chain(self) -> None:
        for i in range(5):
            self.database.sql("INSERT INTO audit_log (actor, plane, action, level, result) VALUES ('system','system',$1,'read','ok')", f"test.akcja{i}")
        self.assertIsNone(self.database.sql("SELECT audit_log_verify()", value=True))
        lines = self.database.sql("SELECT id, prev_hash, entry_hash FROM audit_log ORDER BY id")
        self.assertIsNone(lines[0]["prev_hash"])
        for previous, current in itertools.pairwise(lines):
            self.assertEqual(current["prev_hash"], previous["entry_hash"])
        for command in ("UPDATE audit_log SET result = 'x'", "DELETE FROM audit_log", "TRUNCATE audit_log"):
            with self.subTest(command=command), self.assertRaises(asyncpg.PostgresError) as context:
                self.database.sql(command)
            self.assertIn("tylko do dopisywania", str(context.exception))
        self.assertEqual(self.database.sql("SELECT count(*) FROM audit_log", value=True), len(lines))

    def test_08_chain_violation_is_detected(self) -> None:
        first = self.database.sql("SELECT id FROM audit_log ORDER BY id LIMIT 1 OFFSET 2", value=True)
        # Administrator bazy może wyłączyć wyzwalacz, ale zmiana zostawia ślad w łańcuchu skrótów.
        self.database.sql("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_delete")
        self.database.sql("UPDATE audit_log SET result = 'sfałszowany' WHERE id = $1", first)
        self.database.sql("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_delete")
        self.assertEqual(self.database.sql("SELECT audit_log_verify()", value=True), first)

    def test_09_revert_of_last_migration(self) -> None:
        before = self.database.sql("SELECT count(*) FROM schema_migrations", value=True)
        undone = self._execute(lambda p: migrate.revert_last(p, self.config))
        self.assertEqual(undone, migrate.version(migrate.migration_list(MIGRATIONS)[-1]))  # To jest ostatnia migracja z katalogu.
        self.assertEqual(self.database.sql("SELECT count(*) FROM schema_migrations", value=True), before - 1)
        self.assertEqual(self._execute(lambda p: migrate.migrate_up(p, self.config)), [undone])
        self.assertEqual(self.database.sql("SELECT count(*) FROM autonomy_settings", value=True), 12)

    def _draft_columns(self) -> set[str]:
        lines = self.database.sql("SELECT column_name FROM information_schema.columns WHERE table_name = 'mail_drafts'")
        return {w["column_name"] for w in lines}

    def test_10_migration_013_send_columns_up_and_down(self) -> None:
        fresh = {"sending_started_at", "message_id_header"}
        self.assertLessEqual(fresh, self._draft_columns())
        self.assertEqual(self._execute(lambda p: migrate.revert_last(p, self.config))[:3], "014")
        self.assertEqual(self._execute(lambda p: migrate.revert_last(p, self.config))[:3], "013")
        self.assertFalse(fresh & self._draft_columns(), "powrót 013 usuwa kolumny wysyłki")
        self.assertEqual([v[:3] for v in self._execute(lambda p: migrate.migrate_up(p, self.config))], ["013", "014"])
        self.assertLessEqual(fresh, self._draft_columns())

    def test_11_migration_013_backfills_finished_at_of_finished_tasks(self) -> None:
        self.database.sql(
            "INSERT INTO jobs (kind, state, run_at, created_at, finished_at) VALUES"
            " ('old-postponed', 'deferred', now() - interval '40 days', now() - interval '41 days', NULL),"
            " ('in-progress', 'queued', now(), now(), NULL)"
        )
        self._execute(lambda p: migrate.revert_last(p, self.config))
        self._execute(lambda p: migrate.revert_last(p, self.config))
        self._execute(lambda p: migrate.migrate_up(p, self.config))
        lines = {w["kind"]: w["finished_at"] for w in self.database.sql("SELECT kind, finished_at FROM jobs")}
        self.assertIsNotNone(lines["old-postponed"])
        self.assertIsNone(lines["in-progress"], "zadania niezakończone nie dostają finished_at")


@require_db
class TestVectorDimension(unittest.TestCase):
    def test_dimension_comes_from_configuration(self) -> None:
        base = TestDatabase(vector_dim=64, default_autonomy=2)
        try:
            base.create()
            dimension = base.sql(
                "SELECT atttypmod FROM pg_attribute WHERE attrelid = 'memory_items'::regclass AND attname = 'embedding'",
                value=True,
            )
            self.assertEqual(dimension, 64)
            # Migracja 014 ustawia poziom 0 niezależnie od domyślnej autonomii z konfiguracji.
            self.assertEqual(base.sql("SELECT level FROM autonomy_settings WHERE category = '*'", value=True), 0)
        finally:
            base.remove()


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
