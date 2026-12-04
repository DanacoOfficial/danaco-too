# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Kontrola statyczna migracji SQL (bez uruchamiania bazy): numeracja, idempotencja, tabele i zabezpieczenia audytu."""

import re
import unittest
from pathlib import Path

MIGRACJE = Path(__file__).resolve().parents[3] / "databases" / "too" / "migrations"
PLIKI = sorted(p for p in MIGRACJE.glob("[0-9][0-9][0-9][0-9]-*.sql") if not p.name.endswith(".down.sql"))
TRESC = "\n".join(p.read_text(encoding="utf-8") for p in PLIKI)
WYMAGANE_TABELE = [
    "audit_log", "devices", "pairing_codes", "request_nonces", "conversations", "messages", "model_usage",
    "memory_items", "jobs", "outbox", "schema_migrations", "decisions", "autonomy_settings",
    "credentials",
]  # fmt: skip


class TestMigracjeSql(unittest.TestCase):
    def test_numeracja_rosnaca_bez_powtorzen(self) -> None:
        # luki są dozwolone: numery 0007–0009 nie są używane
        numery = [int(p.name[:4]) for p in PLIKI]
        self.assertEqual(numery, sorted(set(numery)))
        self.assertEqual(numery[:6], [1, 2, 3, 4, 5, 6])

    def test_kazda_migracja_ma_plik_powrotu(self) -> None:
        for plik in PLIKI:
            self.assertTrue(plik.with_name(plik.name[:-4] + ".down.sql").is_file(), plik.name)

    def test_sa_wszystkie_tabele(self) -> None:
        for tabela in WYMAGANE_TABELE:
            self.assertRegex(TRESC, rf"CREATE TABLE IF NOT EXISTS {tabela}\b", tabela)

    def test_migracje_sa_idempotentne(self) -> None:
        """Żadnego gołego CREATE TABLE/INDEX/FUNCTION/TRIGGER — każde z IF NOT EXISTS, OR REPLACE albo poprzedzone DROP."""
        for plik in PLIKI:
            tresc = plik.read_text(encoding="utf-8")
            for wiersz in tresc.splitlines():
                czysty = wiersz.strip().upper()
                if czysty.startswith(("CREATE TABLE ", "CREATE INDEX ", "CREATE UNIQUE INDEX ", "CREATE EXTENSION ")):
                    self.assertIn("IF NOT EXISTS", czysty, f"{plik.name}: {wiersz}")
                if czysty.startswith(("CREATE FUNCTION ", "CREATE VIEW ")):
                    self.fail(f"{plik.name}: użyj CREATE OR REPLACE: {wiersz}")
                if czysty.startswith("CREATE TRIGGER "):
                    nazwa = re.match(r"CREATE TRIGGER (\w+)", wiersz.strip(), re.IGNORECASE).group(1)
                    self.assertRegex(tresc, rf"DROP TRIGGER IF EXISTS {nazwa}\b", f"{plik.name}: {nazwa}")

    def test_znaczniki_sa_znane(self) -> None:
        self.assertEqual(set(re.findall(r"\{\{(\w+)\}\}", TRESC)), {"VECTOR_DIM", "DEFAULT_AUTONOMY"})

    def test_audyt_ma_pola_z_planu(self) -> None:
        blok = re.search(r"CREATE TABLE IF NOT EXISTS audit_log \((.*?)\n\);", TRESC, re.DOTALL)
        self.assertIsNotNone(blok)
        for pole in (
            "ts", "actor", "plane", "action", "level", "params_hash", "params_redacted",
            "approval_id", "result", "undo_token", "conversation_id", "prev_hash",
        ):  # fmt: skip
            self.assertRegex(blok.group(1), rf"\b{pole}\b", pole)
        # żadnej kolumny na treść wiadomości (kolumna zaczyna wiersz definicji)
        self.assertNotRegex(blok.group(1), r"(?m)^\s+(content|body|text|message|payload)\s")

    def test_audyt_nie_pozwala_na_update_delete(self) -> None:
        self.assertIn("BEFORE UPDATE OR DELETE ON audit_log", TRESC)
        self.assertIn("BEFORE TRUNCATE ON audit_log", TRESC)

    def test_pamiec_uzywa_pgvector_z_parametrem_wymiaru(self) -> None:
        self.assertIn("CREATE EXTENSION IF NOT EXISTS vector", TRESC)
        self.assertIn("vector({{VECTOR_DIM}})", TRESC)

    def test_migracja_0013_kolumny_wysylki_i_uzupelnienie_zadan(self) -> None:
        plik = MIGRACJE / "0013-niezawodnosc-kolejki-poczty.sql"
        tresc = plik.read_text(encoding="utf-8")
        self.assertIn(plik, PLIKI)
        self.assertRegex(tresc, r"ALTER TABLE mail_drafts ADD COLUMN IF NOT EXISTS sending_started_at timestamptz;")
        self.assertRegex(tresc, r"ALTER TABLE mail_drafts ADD COLUMN IF NOT EXISTS message_id_header text;")
        self.assertRegex(tresc, r"UPDATE jobs SET finished_at = coalesce\(decided_at, run_at, created_at\)")
        kod = "\n".join(w for w in tresc.splitlines() if not w.lstrip().startswith("--"))
        self.assertNotIn("CHECK", kod, "stany szkicu (CHECK) opisuje kontrakt — migracja ich nie zmienia")
        powrot = plik.with_name("0013-niezawodnosc-kolejki-poczty.down.sql").read_text(encoding="utf-8")
        for kolumna in ("sending_started_at", "message_id_header"):
            self.assertRegex(powrot, rf"DROP COLUMN IF EXISTS {kolumna}\b")

    def test_kolejka_ma_stany_i_proby(self) -> None:
        for fragment in ("max_attempts", "run_at", "locked_by", "'pending_approval'", "'deferred'"):
            self.assertIn(fragment, TRESC)


if __name__ == "__main__":
    unittest.main()
