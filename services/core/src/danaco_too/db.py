# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Warstwa dostępu do PostgreSQL (asyncpg): pula połączeń i pomocnicze funkcje wierszy."""

from __future__ import annotations

import json
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any

import asyncpg

from .config import Config
from .errors import ApiError


async def init_polaczenia(polaczenie: asyncpg.Connection) -> None:
    # jsonb ↔ obiekty Pythona
    await polaczenie.set_type_codec("jsonb", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")
    await polaczenie.set_type_codec("json", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")


async def utworz_pule(konfiguracja: Config) -> asyncpg.Pool:
    argumenty = konfiguracja.pg_polaczenie()
    if not argumenty:
        raise ApiError("E_DATABASE_UNAVAILABLE", "Baza danych nie jest skonfigurowana (pg_host albo pg_dsn).")
    try:
        return await asyncpg.create_pool(
            min_size=1, max_size=konfiguracja.pg_pool_max, init=init_polaczenia, command_timeout=30, **argumenty
        )
    except (OSError, asyncpg.PostgresError) as blad:
        raise ApiError("E_DATABASE_UNAVAILABLE") from blad


def wiersz(rekord: asyncpg.Record | Mapping[str, Any] | None) -> dict[str, Any] | None:
    return None if rekord is None else dict(rekord)


def iso(czas: datetime | None) -> str | None:
    """Czas RFC 3339 w UTC z milisekundami (jak w kopercie)."""
    if czas is None:
        return None
    if czas.tzinfo is None:
        czas = czas.replace(tzinfo=UTC)
    return czas.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")

