# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/db.py
# Responsibility:   Implements db.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Warstwa dostępu do PostgreSQL (asyncpg): pula połączeń i pomocnicze funkcje wierszy."""

from __future__ import annotations

import json
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any

import asyncpg

from .config import Config
from .errors import ApiError


async def init_connections(connection: asyncpg.Connection) -> None:
    # Jsonb i obiekty Pythona.
    await connection.set_type_codec("jsonb", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")
    await connection.set_type_codec("json", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")


async def create_pool(configuration: Config) -> asyncpg.Pool:
    args = configuration.pg_connection()
    if not args:
        raise ApiError("E_DATABASE_UNAVAILABLE", "Baza danych nie jest skonfigurowana (pg_host albo pg_dsn).")
    try:
        return await asyncpg.create_pool(
            min_size=1, max_size=configuration.pg_pool_max, init=init_connections, command_timeout=configuration.db_command_timeout_s, **args
        )
    except (OSError, asyncpg.PostgresError) as error:
        raise ApiError("E_DATABASE_UNAVAILABLE") from error


def line(record: asyncpg.Record | Mapping[str, Any] | None) -> dict[str, Any] | None:
    return None if record is None else dict(record)


def iso(time: datetime | None) -> str | None:
    """Funkcja zwraca czas RFC 3339 w UTC z milisekundami (jak w kopercie)."""
    if time is None:
        return None
    if time.tzinfo is None:
        time = time.replace(tzinfo=UTC)
    return time.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
