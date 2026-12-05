# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/migrate.py
# Responsibility:   Implements migrate.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Migracje SQL: python -m danaco_too.migrate up|status|down.

Pliki databases/migrations/NNN_opis.sql są idempotentne; ewidencja w schema_migrations (wersja + suma
kontrolna). Znaczniki {{VECTOR_DIM}} i {{DEFAULT_AUTONOMY}} podstawiane są z konfiguracji.
"""

from __future__ import annotations

import asyncio
import hashlib
import re
import sys
from pathlib import Path

import asyncpg

from .config import Config, load_config
from .errors import ApiError

MIGRATION_LOCK = 7_300_001
FILE_PATTERN = re.compile(r"^(\d{3})_[a-z0-9_]+\.sql$")


class MigrationError(RuntimeError):
    """Migracja nie może być zastosowana (na przykład zmieniona po zastosowaniu)."""


def migration_list(directory: str | Path) -> list[Path]:
    path = Path(directory)
    if not path.is_dir():
        raise MigrationError(f"Brak katalogu migracji: {directory}")
    files = sorted(p for p in path.iterdir() if FILE_PATTERN.match(p.name))
    numbers = [p.name[:3] for p in files]
    if len(numbers) != len(set(numbers)):
        raise MigrationError("Powtórzony numer migracji")
    return files


def version(file: Path) -> str:
    return file.name[: -len(".sql")]


def sql_after_substitution(content: str, configuration: Config) -> str:
    return content.replace("{{VECTOR_DIM}}", str(int(configuration.vector_dim))).replace(
        "{{DEFAULT_AUTONOMY}}", str(int(configuration.default_autonomy))
    )


def checksum(content: str) -> str:
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


async def _prepare_registry(connection: asyncpg.Connection) -> None:
    await connection.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations ("
        " version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());"
        "ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text"
    )


async def applied(connection: asyncpg.Connection) -> dict[str, str | None]:
    await _prepare_registry(connection)
    lines = await connection.fetch("SELECT version, checksum FROM schema_migrations ORDER BY version")
    return {w["version"]: w["checksum"] for w in lines}


def version_number(version: str) -> int | None:
    """Funkcja zwraca numer migracji z początku nazwy wersji (cyfry przed pierwszym separatorem) albo None."""
    match = re.match(r"\d+", version)
    return int(match.group()) if match else None


def _legacy_versions(registry: dict[str, str | None], files: dict[str, Path], version: str) -> list[str]:
    """Wersje z ewidencji o tym samym numerze co `version`, którym nie odpowiada żaden plik migracji."""
    return sorted(v for v in registry if version_number(v) == version_number(version) and v not in files)


async def reconcile_versions(connection: asyncpg.Connection, config: Config) -> list[tuple[str, str]]:
    """Przepisuje w ewidencji nazwy wersji po przemianowaniu plików migracji.

    Wpis jest przepisywany, gdy plik ma ten sam numer co wersja z ewidencji, tej wersji nie odpowiada żaden plik,
    a suma kontrolna wpisu jest pusta albo zgodna z treścią pliku. Zwraca pary (dawna wersja, nowa wersja).
    """
    registry = await applied(connection)
    files = {version(p): p for p in migration_list(config.migrations_dir)}
    renamed: list[tuple[str, str]] = []
    for name, path in files.items():
        if name in registry:
            continue
        legacy = _legacy_versions(registry, files, name)
        if not legacy:
            continue
        if len(legacy) > 1:
            raise MigrationError(f"Ewidencja zawiera kilka wersji o numerze {version_number(name)}: {', '.join(legacy)}")
        digest = checksum(path.read_text(encoding="utf-8"))
        if registry[legacy[0]] not in (None, digest):
            raise MigrationError(f"Migracja {legacy[0]} ma inną treść niż plik {name} (inna suma kontrolna)")
        await connection.execute(
            "UPDATE schema_migrations SET version = $1, checksum = $2 WHERE version = $3", name, digest, legacy[0]
        )
        renamed.append((legacy[0], name))
    return renamed


async def migrate_up(connection: asyncpg.Connection, configuration: Config) -> list[str]:
    """Stosuje brakujące migracje po kolei; zwraca listę nowo zastosowanych wersji."""
    fresh: list[str] = []
    await connection.execute("SELECT pg_advisory_lock($1)", MIGRATION_LOCK)
    try:
        for legacy, current in await reconcile_versions(connection, configuration):
            print(f"ewidencja: {legacy} → {current}")
        registry = await applied(connection)
        for file in migration_list(configuration.migrations_dir):
            content = file.read_text(encoding="utf-8")
            total = checksum(content)
            migration_version = version(file)
            if migration_version in registry:
                if registry[migration_version] not in (None, total):
                    raise MigrationError(f"Migracja {migration_version} została zmieniona po zastosowaniu (inna suma kontrolna)")
                continue
            async with connection.transaction():
                await connection.execute(sql_after_substitution(content, configuration))
                await connection.execute(
                    "INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)"
                    " ON CONFLICT (version) DO UPDATE SET checksum = EXCLUDED.checksum",
                    migration_version,
                    total,
                )
            fresh.append(migration_version)
    finally:
        await connection.execute("SELECT pg_advisory_unlock($1)", MIGRATION_LOCK)
    return fresh


async def revert_last(connection: asyncpg.Connection, configuration: Config) -> str | None:
    """Wykonuje plik .down.sql ostatniej zastosowanej migracji i usuwa ją z ewidencji."""
    await reconcile_versions(connection, configuration)
    registry = await applied(connection)
    if not registry:
        return None
    last = max(registry)
    file = Path(configuration.migrations_dir) / f"{last}.down.sql"
    if not file.is_file():
        raise MigrationError(f"Brak pliku powrotu dla migracji {last}")
    async with connection.transaction():
        await connection.execute(sql_after_substitution(file.read_text(encoding="utf-8"), configuration))
        await connection.execute("DELETE FROM schema_migrations WHERE version = $1", last)
    return last


async def _connect(configuration: Config) -> asyncpg.Connection:
    args = configuration.pg_connection()
    if not args:
        raise ApiError("E_DATABASE_UNAVAILABLE", "Baza danych nie jest skonfigurowana (pg_host albo pg_dsn).")
    return await asyncpg.connect(**args)


async def run(command: str, configuration: Config) -> int:
    connection = await _connect(configuration)
    try:
        if command == "up":
            fresh = await migrate_up(connection, configuration)
            print(f"zastosowano migracji: {len(fresh)}" + (f" ({', '.join(fresh)})" if fresh else ""))
        elif command == "status":
            registry = await applied(connection)
            files = {version(p): p for p in migration_list(configuration.migrations_dir)}
            for name in files:
                legacy = [] if name in registry else _legacy_versions(registry, files, name)
                state = "zastosowana" if name in registry or legacy else "oczekuje  "
                print(f"{state}  {name}" + (f" (w ewidencji jako {legacy[0]})" if legacy else ""))
        elif command == "down":
            undone = await revert_last(connection, configuration)
            print(f"cofnięto: {undone}" if undone else "brak zastosowanych migracji")
        else:
            print("Użycie: python -m danaco_too.migrate up|status|down", file=sys.stderr)
            return 2
    finally:
        await connection.close()
    return 0


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    command = args[0] if args else "up"
    try:
        return asyncio.run(run(command, load_config()))
    except (MigrationError, ApiError) as error:
        print(f"migrate: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
