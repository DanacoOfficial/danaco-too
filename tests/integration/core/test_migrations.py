# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Migracje na żywym PostgreSQL 18 + pgvector: stosowanie, idempotencja, suma kontrolna, powrót, wymiar wektora, audyt."""

import asyncio
import itertools
import unittest
from pathlib import Path

import asyncpg
from danaco_too import migrate
from helpers import BazaTestowa, wymagaj_bazy

MIGRACJE = Path(__file__).resolve().parents[3] / "databases" / "too" / "migrations"


@wymagaj_bazy
class TestMigracje(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.baza = BazaTestowa()
        cls.config = cls.baza.utworz(migruj=False)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.baza.usun()

    def _wykonaj(self, korutyna_fabryka):
        async def praca():
            polaczenie = await asyncpg.connect(**self.config.pg_polaczenie())
            try:
                return await korutyna_fabryka(polaczenie)
            finally:
                await polaczenie.close()

        return asyncio.run(praca())

    def test_01_stosuje_wszystkie_migracje_i_ewidencjonuje_sumy(self) -> None:
        nowe = self._wykonaj(lambda p: migrate.migruj_w_gore(p, self.config))
        oczekiwane = [migrate.wersja(p) for p in migrate.lista_migracji(MIGRACJE)]
        self.assertEqual(nowe, oczekiwane)
        self.assertGreaterEqual(len(nowe), 6)
        wiersze = self.baza.sql("SELECT version, checksum FROM schema_migrations ORDER BY version")
        self.assertEqual([w["version"] for w in wiersze], oczekiwane)
        self.assertTrue(all(len(w["checksum"]) == 64 for w in wiersze))

    def test_02_ponowne_uruchomienie_niczego_nie_zmienia(self) -> None:
        self.assertEqual(self._wykonaj(lambda p: migrate.migruj_w_gore(p, self.config)), [])

    def test_03_kazdy_plik_sql_jest_idempotentny_przy_recznym_uruchomieniu(self) -> None:
        for plik in migrate.lista_migracji(MIGRACJE):
            tresc = migrate.sql_po_podstawieniu(plik.read_text(encoding="utf-8"), self.config)
            with self.subTest(plik=plik.name):
                self._wykonaj(lambda p, t=tresc: p.execute(t))

    def test_04_zmiana_zastosowanej_migracji_jest_wykryta(self) -> None:
        self.baza.sql("UPDATE schema_migrations SET checksum = 'zmieniona' WHERE version LIKE '0003-%'")
        with self.assertRaises(migrate.BladMigracji):
            self._wykonaj(lambda p: migrate.migruj_w_gore(p, self.config))
        self.baza.sql("UPDATE schema_migrations SET checksum = NULL WHERE version LIKE '0003-%'")  # NULL = jeszcze nieznana suma
        self._wykonaj(lambda p: migrate.migruj_w_gore(p, self.config))

    def test_04b_registry_is_reconciled_after_file_rename(self) -> None:
        """Wpis z dawną nazwą pliku (ten sam numer i ta sama suma) dostaje nową nazwę bez ponownego stosowania."""
        self.baza.sql("UPDATE schema_migrations SET version = '0004-kolejka' WHERE version = '0004-queue'")
        self.assertEqual(self._wykonaj(lambda p: migrate.migruj_w_gore(p, self.config)), [])
        versions = [w["version"] for w in self.baza.sql("SELECT version FROM schema_migrations WHERE version LIKE '0004-%'")]
        self.assertEqual(versions, ["0004-queue"])

    def test_04c_rename_with_different_checksum_is_rejected(self) -> None:
        self.baza.sql("UPDATE schema_migrations SET version = '0004-kolejka', checksum = 'inna' WHERE version = '0004-queue'")
        with self.assertRaises(migrate.BladMigracji):
            self._wykonaj(lambda p: migrate.migruj_w_gore(p, self.config))
        self.baza.sql("UPDATE schema_migrations SET version = '0004-queue', checksum = NULL WHERE version = '0004-kolejka'")
        self.assertEqual(self._wykonaj(lambda p: migrate.migruj_w_gore(p, self.config)), [])

    def test_05_tabele_wektor_i_indeks_hnsw_istnieja(self) -> None:
        tabele = {w["tablename"] for w in self.baza.sql("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")}
        self.assertTrue({"devices", "pairing_codes", "request_nonces", "conversations", "messages", "model_usage",
                         "memory_items", "jobs", "outbox", "audit_log", "decisions", "autonomy_settings"} <= tabele)  # fmt: skip
        wymiar = self.baza.sql(
            "SELECT atttypmod FROM pg_attribute WHERE attrelid = 'memory_items'::regclass AND attname = 'embedding'",
            wartosc=True,
        )
        self.assertEqual(wymiar, 1024)
        indeksy = {w["indexname"] for w in self.baza.sql("SELECT indexname FROM pg_indexes WHERE tablename = 'memory_items'")}
        self.assertIn("memory_items_embedding_idx", indeksy)
        self.assertEqual(self.baza.sql("SELECT extversion FROM pg_extension WHERE extname = 'vector'", wartosc=True)[:3], "0.8")

    def test_06_kategorie_autonomii_i_poziom_domyslny(self) -> None:
        ustawienia = {w["category"]: w for w in self.baza.sql("SELECT * FROM autonomy_settings")}
        self.assertEqual(ustawienia["*"]["level"], 1)
        for kategoria in ("clients_legal", "finance", "commitments", "one_time_codes", "spam", "unknown_sender"):
            self.assertEqual(ustawienia[kategoria]["locked_max_level"], 0, kategoria)
        self.assertEqual(ustawienia["work_admin"]["locked_max_level"], 2)

    def test_07_audyt_tylko_do_dopisywania_i_lancuch_skrotow(self) -> None:
        for i in range(5):
            self.baza.sql("INSERT INTO audit_log (actor, plane, action, level, result) VALUES ('system','system',$1,'read','ok')", f"test.akcja{i}")
        self.assertIsNone(self.baza.sql("SELECT audit_log_verify()", wartosc=True))
        wiersze = self.baza.sql("SELECT id, prev_hash, entry_hash FROM audit_log ORDER BY id")
        self.assertIsNone(wiersze[0]["prev_hash"])
        for poprzedni, biezacy in itertools.pairwise(wiersze):
            self.assertEqual(biezacy["prev_hash"], poprzedni["entry_hash"])
        for polecenie in ("UPDATE audit_log SET result = 'x'", "DELETE FROM audit_log", "TRUNCATE audit_log"):
            with self.subTest(polecenie=polecenie), self.assertRaises(asyncpg.PostgresError) as kontekst:
                self.baza.sql(polecenie)
            self.assertIn("tylko do dopisywania", str(kontekst.exception))
        self.assertEqual(self.baza.sql("SELECT count(*) FROM audit_log", wartosc=True), len(wiersze))

    def test_08_naruszenie_lancucha_jest_wykrywane(self) -> None:
        pierwszy = self.baza.sql("SELECT id FROM audit_log ORDER BY id LIMIT 1 OFFSET 2", wartosc=True)
        # właściciel bazy może wyłączyć wyzwalacz, ale zmiana zostawia ślad w łańcuchu skrótów
        self.baza.sql("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_delete")
        self.baza.sql("UPDATE audit_log SET result = 'sfałszowany' WHERE id = $1", pierwszy)
        self.baza.sql("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_delete")
        self.assertEqual(self.baza.sql("SELECT audit_log_verify()", wartosc=True), pierwszy)

    def test_09_powrot_ostatniej_migracji(self) -> None:
        przed = self.baza.sql("SELECT count(*) FROM schema_migrations", wartosc=True)
        cofnieta = self._wykonaj(lambda p: migrate.cofnij_ostatnia(p, self.config))
        self.assertEqual(cofnieta, migrate.wersja(migrate.lista_migracji(MIGRACJE)[-1]))  # ostatnia z katalogu
        self.assertEqual(self.baza.sql("SELECT count(*) FROM schema_migrations", wartosc=True), przed - 1)
        self.assertEqual(self._wykonaj(lambda p: migrate.migruj_w_gore(p, self.config)), [cofnieta])
        self.assertEqual(self.baza.sql("SELECT count(*) FROM autonomy_settings", wartosc=True), 12)

    def _kolumny_szkicow(self) -> set[str]:
        wiersze = self.baza.sql("SELECT column_name FROM information_schema.columns WHERE table_name = 'mail_drafts'")
        return {w["column_name"] for w in wiersze}

    def test_10_migracja_0013_kolumny_wysylki_w_gore_i_w_dol(self) -> None:
        nowe = {"sending_started_at", "message_id_header"}
        self.assertLessEqual(nowe, self._kolumny_szkicow())
        self.assertEqual(self._wykonaj(lambda p: migrate.cofnij_ostatnia(p, self.config))[:4], "0013")
        self.assertFalse(nowe & self._kolumny_szkicow(), "powrót 0013 usuwa kolumny wysyłki")
        self.assertEqual(self._wykonaj(lambda p: migrate.migruj_w_gore(p, self.config))[0][:4], "0013")
        self.assertLessEqual(nowe, self._kolumny_szkicow())

    def test_11_migracja_0013_uzupelnia_finished_at_zakonczonych_zadan(self) -> None:
        self.baza.sql(
            "INSERT INTO jobs (kind, state, run_at, created_at, finished_at) VALUES"
            " ('stare-odlozone', 'deferred', now() - interval '40 days', now() - interval '41 days', NULL),"
            " ('w-toku', 'queued', now(), now(), NULL)"
        )
        self._wykonaj(lambda p: migrate.cofnij_ostatnia(p, self.config))
        self._wykonaj(lambda p: migrate.migruj_w_gore(p, self.config))
        wiersze = {w["kind"]: w["finished_at"] for w in self.baza.sql("SELECT kind, finished_at FROM jobs")}
        self.assertIsNotNone(wiersze["stare-odlozone"])
        self.assertIsNone(wiersze["w-toku"], "zadania niezakończone nie dostają finished_at")


@wymagaj_bazy
class TestWymiarWektora(unittest.TestCase):
    def test_wymiar_wynika_z_konfiguracji(self) -> None:
        baza = BazaTestowa(vector_dim=64, default_autonomy=2)
        try:
            baza.utworz()
            wymiar = baza.sql(
                "SELECT atttypmod FROM pg_attribute WHERE attrelid = 'memory_items'::regclass AND attname = 'embedding'",
                wartosc=True,
            )
            self.assertEqual(wymiar, 64)
            self.assertEqual(baza.sql("SELECT level FROM autonomy_settings WHERE category = '*'", wartosc=True), 2)
        finally:
            baza.usun()


if __name__ == "__main__":
    unittest.main()
