# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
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

from .config import Config, wczytaj_konfiguracje
from .errors import ApiError

BLOKADA_MIGRACJI = 7_300_001
WZORZEC_PLIKU = re.compile(r"^(\d{3})_[a-z0-9_]+\.sql$")


class BladMigracji(RuntimeError):
    """Migracja nie może być zastosowana (np. zmieniona po zastosowaniu)."""


def lista_migracji(katalog: str | Path) -> list[Path]:
    sciezka = Path(katalog)
    if not sciezka.is_dir():
        raise BladMigracji(f"Brak katalogu migracji: {katalog}")
    pliki = sorted(p for p in sciezka.iterdir() if WZORZEC_PLIKU.match(p.name))
    numery = [p.name[:3] for p in pliki]
    if len(numery) != len(set(numery)):
        raise BladMigracji("Powtórzony numer migracji")
    return pliki


def wersja(plik: Path) -> str:
    return plik.name[: -len(".sql")]


def sql_po_podstawieniu(tresc: str, konfiguracja: Config) -> str:
    return tresc.replace("{{VECTOR_DIM}}", str(int(konfiguracja.vector_dim))).replace(
        "{{DEFAULT_AUTONOMY}}", str(int(konfiguracja.default_autonomy))
    )


def suma_kontrolna(tresc: str) -> str:
    return hashlib.sha256(tresc.encode("utf-8")).hexdigest()


async def _przygotuj_ewidencje(polaczenie: asyncpg.Connection) -> None:
    await polaczenie.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations ("
        " version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());"
        "ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text"
    )


async def zastosowane(polaczenie: asyncpg.Connection) -> dict[str, str | None]:
    await _przygotuj_ewidencje(polaczenie)
    wiersze = await polaczenie.fetch("SELECT version, checksum FROM schema_migrations ORDER BY version")
    return {w["version"]: w["checksum"] for w in wiersze}


def version_number(version: str) -> int | None:
    """Numer migracji z początku nazwy wersji (cyfry przed pierwszym separatorem) albo None."""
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
    registry = await zastosowane(connection)
    files = {wersja(p): p for p in lista_migracji(config.migrations_dir)}
    renamed: list[tuple[str, str]] = []
    for version, path in files.items():
        if version in registry:
            continue
        legacy = _legacy_versions(registry, files, version)
        if not legacy:
            continue
        if len(legacy) > 1:
            raise BladMigracji(f"Ewidencja zawiera kilka wersji o numerze {version_number(version)}: {', '.join(legacy)}")
        checksum = suma_kontrolna(path.read_text(encoding="utf-8"))
        if registry[legacy[0]] not in (None, checksum):
            raise BladMigracji(f"Migracja {legacy[0]} ma inną treść niż plik {version} (inna suma kontrolna)")
        await connection.execute(
            "UPDATE schema_migrations SET version = $1, checksum = $2 WHERE version = $3", version, checksum, legacy[0]
        )
        renamed.append((legacy[0], version))
    return renamed


async def migruj_w_gore(polaczenie: asyncpg.Connection, konfiguracja: Config) -> list[str]:
    """Stosuje brakujące migracje po kolei; zwraca listę nowo zastosowanych wersji."""
    nowe: list[str] = []
    await polaczenie.execute("SELECT pg_advisory_lock($1)", BLOKADA_MIGRACJI)
    try:
        for legacy, current in await reconcile_versions(polaczenie, konfiguracja):
            print(f"ewidencja: {legacy} → {current}")
        ewidencja = await zastosowane(polaczenie)
        for plik in lista_migracji(konfiguracja.migrations_dir):
            tresc = plik.read_text(encoding="utf-8")
            suma = suma_kontrolna(tresc)
            ver = wersja(plik)
            if ver in ewidencja:
                if ewidencja[ver] not in (None, suma):
                    raise BladMigracji(f"Migracja {ver} została zmieniona po zastosowaniu (inna suma kontrolna)")
                continue
            async with polaczenie.transaction():
                await polaczenie.execute(sql_po_podstawieniu(tresc, konfiguracja))
                await polaczenie.execute(
                    "INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)"
                    " ON CONFLICT (version) DO UPDATE SET checksum = EXCLUDED.checksum",
                    ver,
                    suma,
                )
            nowe.append(ver)
    finally:
        await polaczenie.execute("SELECT pg_advisory_unlock($1)", BLOKADA_MIGRACJI)
    return nowe


async def cofnij_ostatnia(polaczenie: asyncpg.Connection, konfiguracja: Config) -> str | None:
    """Wykonuje plik .down.sql ostatniej zastosowanej migracji i usuwa ją z ewidencji."""
    await reconcile_versions(polaczenie, konfiguracja)
    ewidencja = await zastosowane(polaczenie)
    if not ewidencja:
        return None
    ostatnia = max(ewidencja)
    plik = Path(konfiguracja.migrations_dir) / f"{ostatnia}.down.sql"
    if not plik.is_file():
        raise BladMigracji(f"Brak pliku powrotu dla migracji {ostatnia}")
    async with polaczenie.transaction():
        await polaczenie.execute(sql_po_podstawieniu(plik.read_text(encoding="utf-8"), konfiguracja))
        await polaczenie.execute("DELETE FROM schema_migrations WHERE version = $1", ostatnia)
    return ostatnia


async def _polacz(konfiguracja: Config) -> asyncpg.Connection:
    argumenty = konfiguracja.pg_polaczenie()
    if not argumenty:
        raise ApiError("E_DATABASE_UNAVAILABLE", "Baza danych nie jest skonfigurowana (pg_host albo pg_dsn).")
    return await asyncpg.connect(**argumenty)


async def uruchom(polecenie: str, konfiguracja: Config) -> int:
    polaczenie = await _polacz(konfiguracja)
    try:
        if polecenie == "up":
            nowe = await migruj_w_gore(polaczenie, konfiguracja)
            print(f"zastosowano migracji: {len(nowe)}" + (f" ({', '.join(nowe)})" if nowe else ""))
        elif polecenie == "status":
            registry = await zastosowane(polaczenie)
            files = {wersja(p): p for p in lista_migracji(konfiguracja.migrations_dir)}
            for version in files:
                legacy = [] if version in registry else _legacy_versions(registry, files, version)
                state = "zastosowana" if version in registry or legacy else "oczekuje  "
                print(f"{state}  {version}" + (f" (w ewidencji jako {legacy[0]})" if legacy else ""))
        elif polecenie == "down":
            cofnieta = await cofnij_ostatnia(polaczenie, konfiguracja)
            print(f"cofnięto: {cofnieta}" if cofnieta else "brak zastosowanych migracji")
        else:
            print("Użycie: python -m danaco_too.migrate up|status|down", file=sys.stderr)
            return 2
    finally:
        await polaczenie.close()
    return 0


def main(argv: list[str] | None = None) -> int:
    argumenty = sys.argv[1:] if argv is None else argv
    polecenie = argumenty[0] if argumenty else "up"
    try:
        return asyncio.run(uruchom(polecenie, wczytaj_konfiguracje()))
    except (BladMigracji, ApiError) as blad:
        print(f"migrate: {blad}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
