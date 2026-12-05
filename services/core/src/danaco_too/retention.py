# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/retention.py
# Responsibility:   Implements retention.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Retencja danych: python -m danaco_too.retention [--dry-run]  (nazwa modułu to kontrakt jednostki danaco-too-retention).

Usuwa dane po upływie okresów z konfiguracji (klasy `retention_class`), czyści zużyte nonce i kody
rejestracji, zapisuje poza bazą dobowy skrót dziennika audytowego i dopisuje wpis `retention.run` (same liczby).
Dziennik audytowy jest nienaruszalny (tylko dopisywanie) — jego retencja wymaga osobnej procedury (partycjonowanie); pamięć długoterminowa nie jest usuwana, tylko zgłaszana do przeglądu (co 90 dni).
"""

from __future__ import annotations

import asyncio
import json
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import asyncpg

from .audit import AuditLog
from .config import Config, load_config
from .db import init_connections
from .errors import ApiError


def _rules(k: Config) -> list[tuple[str, str, tuple[Any, ...]]]:
    """(nazwa, warunek SQL po FROM, parametry); każda reguła to `DELETE FROM <tabela> WHERE …`."""
    def days(n: int) -> timedelta:
        return timedelta(days=n)

    return [
        ("messages_assistant_conversation",
         "messages WHERE retention_class = 'assistant_conversation' AND created_at < now() - $1::interval",
         (days(k.retention_assistant_conversation_days),)),
        ("messages_third_party_content",
         "messages WHERE retention_class = 'third_party_content' AND created_at < now() - $1::interval",
         (days(k.retention_third_party_content_days),)),
        ("messages_transcript",
         "messages WHERE retention_class = 'transcript' AND created_at < now() - $1::interval",
         (days(k.retention_transcript_days),)),
        ("memory_deleted",
         "memory_items WHERE deleted_at IS NOT NULL AND deleted_at < now() - $1::interval",
         (days(k.retention_memory_deleted_days),)),
        ("memory_short_term",
         "memory_items WHERE kind = 'short_term' AND deleted_at IS NULL AND created_at < now() - $1::interval",
         (days(k.retention_short_term_memory_days),)),
        ("jobs_finished",
         ("jobs WHERE state IN ('done', 'failed', 'rejected', 'deferred')"
          " AND coalesce(finished_at, run_at, created_at) < now() - $1::interval"),
         (days(k.retention_jobs_days),)),
        ("decisions_closed",
         "decisions WHERE state IN ('resolved', 'withdrawn') AND coalesce(resolved_at, last_seen_at) < now() - $1::interval",
         (days(k.retention_jobs_days),)),
        # outbox: zakończone wpisy wysyłki z opóźnieniem (pending zostaje do wysłania albo wygaśnięcia)
        ("outbox_finished",
         "outbox WHERE state IN ('sent', 'expired', 'cancelled') AND send_at < now() - interval '7 days'", ()),
        # rozmowy bez wiadomości (pusta rozmowa po retencji wiadomości); z kosztem w model_usage zostają, bo
        # ON DELETE CASCADE skasowałby historię kosztów
        ("conversations_empty",
         ("conversations c WHERE c.updated_at < now() - $1::interval"
          " AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id)"
          " AND NOT EXISTS (SELECT 1 FROM model_usage u WHERE u.conversation_id = c.id)"),
         (days(k.retention_assistant_conversation_days),)),
        # model_usage: bez retencji — to historia kosztów modelu (jeden wąski wiersz na turę, bez treści), potrzebna do
        # raportów i budżetu; usuwa ją tylko kasowanie rozmowy (CASCADE), którego retencja nie wykonuje dla rozmów z kosztem.
        ("request_nonces", "request_nonces WHERE expires_at < now()", ()),
        ("pairing_codes_expired",
         ("pairing_codes WHERE (used_at IS NULL AND expires_at < now() - interval '1 day')"
          " OR (used_at IS NOT NULL AND used_at < now() - interval '30 days')"), ()),
    ]  # fmt: skip


async def run_retention(pool: asyncpg.Pool, configuration: Config, dry_run: bool = False) -> dict[str, Any]:
    """Wykonuje (lub tylko liczy) usuwanie; zwraca liczby wierszy per reguła."""
    result: dict[str, Any] = {"dry_run": dry_run}
    async with pool.acquire() as connection:
        for name, condition, params in _rules(configuration):
            if dry_run:
                n = await connection.fetchval(f"SELECT count(*) FROM {condition}", *params)
            else:
                n = await connection.fetchval(
                    f"WITH d AS (DELETE FROM {condition} RETURNING 1) SELECT count(*) FROM d", *params
                )
            result[name] = int(n)
        result["memory_long_term_review_due"] = int(
            await connection.fetchval(
                "SELECT count(*) FROM memory_items WHERE kind = 'long_term' AND deleted_at IS NULL"
                " AND updated_at < now() - $1::interval",
                timedelta(days=configuration.retention_long_term_review_days),
            )
        )
    if not dry_run:
        audit = AuditLog(pool)
        directory = configuration.audit_digest_dir or (str(Path(configuration.data_dir) / "audit-digest") if configuration.data_dir else "")
        if directory:
            today = datetime.now(UTC).date()
            saved = [await audit.write_daily_digest(directory, d) for d in (today - timedelta(days=1), today)]
            result["audit_digest_files"] = sum(1 for z in saved if z)
        await audit.record("system", "retention.run", "change", "ok", plane="system",
                           params={k: v for k, v in result.items() if isinstance(v, int | bool)})  # fmt: skip
    return result


async def _run(dry_run: bool) -> int:
    configuration = load_config()
    args = configuration.pg_connection()
    if not args:
        raise ApiError("E_DATABASE_UNAVAILABLE", "Baza danych nie jest skonfigurowana (pg_host albo pg_dsn).")
    pool = await asyncpg.create_pool(min_size=1, max_size=configuration.retention_pool_max, init=init_connections, **args)
    try:
        result = await run_retention(pool, configuration, dry_run)
    finally:
        await pool.close()
    print(json.dumps(result, ensure_ascii=False, sort_keys=True))
    return 0


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    unknown_items = [a for a in args if a != "--dry-run"]
    if unknown_items:
        print("Użycie: python -m danaco_too.retention [--dry-run]", file=sys.stderr)
        return 2
    try:
        return asyncio.run(_run("--dry-run" in args))
    except (ApiError, OSError, asyncpg.PostgresError) as error:
        print(f"retention: {type(error).__name__}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
