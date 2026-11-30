# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Migracje SQL: python -m danaco_too.migrate up|status|down.

Pliki databases/too/migrations/NNNN-opis.sql są idempotentne; ewidencja w schema_migrations (wersja + suma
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
WZORZEC_PLIKU = re.compile(r"^(\d{4})-[a-z0-9\-]+\.sql$")


class BladMigracji(RuntimeError):
    """Migracja nie może być zastosowana (np. zmieniona po zastosowaniu)."""


def lista_migracji(katalog: str | Path) -> list[Path]:
    sciezka = Path(katalog)
    if not sciezka.is_dir():
        raise BladMigracji(f"Brak katalogu migracji: {katalog}")
    pliki = sorted(p for p in sciezka.iterdir() if WZORZEC_PLIKU.match(p.name))
    numery = [p.name[:4] for p in pliki]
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


async def migruj_w_gore(polaczenie: asyncpg.Connection, konfiguracja: Config) -> list[str]:
    """Stosuje brakujące migracje po kolei; zwraca listę nowo zastosowanych wersji."""
    nowe: list[str] = []
    await polaczenie.execute("SELECT pg_advisory_lock($1)", BLOKADA_MIGRACJI)
    try:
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
            ewidencja = await zastosowane(polaczenie)
            for plik in lista_migracji(konfiguracja.migrations_dir):
                print(f"{'zastosowana' if wersja(plik) in ewidencja else 'oczekuje  '}  {wersja(plik)}")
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
