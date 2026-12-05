# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_migration_checksums.py
# Responsibility:   Implements test_migration_checksums.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl

"""Zastosowane migracje są niezmienne: sumy kontrolne plików muszą zgadzać się z wykazem databases/migrations/checksums.tsv.

Plik migracji, który różni się od zapisanego w wykazie (nagłówek, stopka, zmiana białych znaków), nie zgadza się z sumą w tabeli
`schema_migrations` baz stagingu i produkcji, więc `python -m danaco_too.migrate up` kończy się błędem „zmieniona po zastosowaniu”.
Nową migrację dopisuje się do wykazu wierszem na końcu; istniejących wierszy się nie zmienia.
"""

import json
import re
import shutil
import tempfile
import unittest
from pathlib import Path

from danaco_too.migrate import checksum, migration_list

REPOSITORY = Path(__file__).resolve().parents[3]
MIGRATIONS = REPOSITORY / "databases" / "migrations"
MANIFEST = MIGRATIONS / "checksums.tsv"
SUM_PATTERN = re.compile(r"^[0-9a-f]{64}$")


def read_manifest(path: Path) -> list[tuple[str, str]]:
    rows: list[tuple[str, str]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        name, _, digest = line.partition("\t")
        rows.append((name, digest))
    return rows


def differences(directory: Path, manifest: list[tuple[str, str]]) -> list[str]:
    """Porównuje pliki *.sql katalogu z wykazem; zwraca opis każdej różnicy (pusta lista = zgodność)."""
    listed = dict(manifest)
    present = {path.name: checksum(path.read_text(encoding="utf-8")) for path in sorted(directory.glob("*.sql"))}
    problems = [f"{name}: plik zmieniony po zastosowaniu (suma {present[name][:12]} zamiast {listed[name][:12]})"
                for name in present if name in listed and present[name] != listed[name]]  # fmt: skip
    problems += [f"{name}: brak wiersza w wykazie (dopisz go na końcu checksums.tsv)" for name in present if name not in listed]
    problems += [f"{name}: wiersz wykazu bez pliku" for name in listed if name not in present]
    return problems


def copy_migrations(target: Path) -> None:
    for path in MIGRATIONS.glob("*.sql"):
        shutil.copy(path, target / path.name)


class TestMigrationChecksums(unittest.TestCase):
    def test_files_match_the_manifest(self) -> None:
        self.assertEqual(differences(MIGRATIONS, read_manifest(MANIFEST)), [])

    def test_manifest_is_well_formed(self) -> None:
        rows = read_manifest(MANIFEST)
        names = [name for name, _ in rows]
        self.assertEqual(names, sorted(names), "wiersze wykazu mają być uporządkowane po nazwie pliku")
        self.assertEqual(len(names), len(set(names)), "powtórzony wiersz wykazu")
        for name, digest in rows:
            self.assertRegex(digest, SUM_PATTERN, name)
            self.assertTrue(name.endswith(".sql"), name)

    def test_every_migration_picked_up_by_the_migrator_is_listed(self) -> None:
        listed = {name for name, _ in read_manifest(MANIFEST)}
        for path in migration_list(MIGRATIONS):
            self.assertIn(path.name, listed)
            self.assertIn(path.name.replace(".sql", ".down.sql"), listed, "migracja bez pliku powrotu w wykazie")

    def test_header_added_to_an_applied_migration_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            copy = Path(directory)
            copy_migrations(copy)
            first = min(copy.glob("*.sql"))
            first.write_text("-- Copyright (c) 2026 Danaco Official\n" + first.read_text(encoding="utf-8"), encoding="utf-8")
            problems = differences(copy, read_manifest(MANIFEST))
        self.assertEqual(len(problems), 1)
        self.assertIn(first.name, problems[0])
        self.assertIn("zmieniony", problems[0])

    def test_new_migration_without_manifest_row_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            copy = Path(directory)
            copy_migrations(copy)
            (copy / "999_new.sql").write_text("SELECT 1;\n", encoding="utf-8")
            problems = differences(copy, read_manifest(MANIFEST))
        self.assertEqual(problems, ["999_new.sql: brak wiersza w wykazie (dopisz go na końcu checksums.tsv)"])

    def test_removed_migration_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            copy = Path(directory)
            copy_migrations(copy)
            victim = min(copy.glob("*.sql"))
            victim.unlink()
            problems = differences(copy, read_manifest(MANIFEST))
        self.assertEqual(problems, [f"{victim.name}: wiersz wykazu bez pliku"])

    def test_migrations_are_exempt_from_headers(self) -> None:
        configuration = json.loads((REPOSITORY / ".github" / "project-standard.json").read_text(encoding="utf-8"))
        self.assertIn("databases/migrations/**", configuration["header_exempt"])


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
