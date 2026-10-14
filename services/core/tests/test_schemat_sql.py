"""Kontrola statyczna schematu SQL (bez uruchamiania bazy): wymagane tabele i zabezpieczenia audytu."""

import re
import unittest
from pathlib import Path

SCHEMAT = Path(__file__).resolve().parents[3] / "databases" / "too" / "schema"
TRESC = "\n".join(p.read_text(encoding="utf-8") for p in sorted(SCHEMAT.glob("*.sql")))
WYMAGANE_TABELE = [
    "audit_log", "devices", "pairing_codes", "conversations", "messages",
    "memory_items", "jobs", "outbox", "schema_migrations",
]  # fmt: skip


class TestSchematSql(unittest.TestCase):
    def test_sa_wszystkie_tabele_bazowe(self) -> None:
        for tabela in WYMAGANE_TABELE:
            self.assertRegex(TRESC, rf"CREATE TABLE (IF NOT EXISTS )?{tabela}\b", tabela)

    def test_audyt_ma_pola_z_planu(self) -> None:
        blok = re.search(r"CREATE TABLE audit_log \((.*?)\n\);", TRESC, re.DOTALL)
        self.assertIsNotNone(blok)
        for pole in (
            "ts", "actor", "plane", "action", "level", "params_hash", "params_redacted",
            "approval_id", "result", "undo_token", "conversation_id", "prev_hash",
        ):  # fmt: skip
            self.assertRegex(blok.group(1), rf"\b{pole}\b", pole)

    def test_audyt_nie_pozwala_na_update_delete(self) -> None:
        self.assertIn("BEFORE UPDATE OR DELETE ON audit_log", TRESC)
        self.assertIn("BEFORE TRUNCATE ON audit_log", TRESC)

    def test_pamiec_uzywa_pgvector(self) -> None:
        self.assertIn("CREATE EXTENSION IF NOT EXISTS vector", TRESC)
        self.assertIn("embedding        vector(", TRESC)


if __name__ == "__main__":
    unittest.main()
