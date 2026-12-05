# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/audit.py
# Responsibility:   Implements audit.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Dziennik audytowy: kto, co, kiedy, skutek — bez treści wiadomości.

Tabela audit_log jest tylko do dopisywania (wyzwalacze), z łańcuchem skrótów liczonym w bazie. Do dziennika trafiają
wyłącznie skróty parametrów (SHA-256) i parametry zredagowane (redact.zredaguj).
"""

from __future__ import annotations

import secrets
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import asyncpg

from .constants import PAGE_SIZE
from .db import iso
from .redact import hash_params, redact

LEVELS = ("read", "change", "critical")
UNDO_WINDOW = timedelta(days=7)


class AuditLog:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self.pool = pool

    async def record(
        self,
        actor: str,
        action: str,
        level: str,
        result: str,
        *,
        plane: str = "command",
        params: Any = None,
        conversation_id: str | None = None,
        approval_id: str | None = None,
        with_undo: bool = False,
        connection: asyncpg.Connection | None = None,
    ) -> tuple[int, str | None]:
        """Dopisuje wpis; zwraca (id wpisu, token cofnięcia albo None)."""
        if level not in LEVELS:
            raise ValueError(f"nieznany poziom działania: {level}")
        undo = secrets.token_urlsafe(16) if with_undo else None
        query = (
            "INSERT INTO audit_log (actor, plane, action, level, params_hash, params_redacted, approval_id,"
            " result, undo_token, conversation_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id"
        )
        args = (
            actor, plane, action, level,
            hash_params(params) if params is not None else None,
            redact(params) if params is not None else None,
            approval_id, result[:200], undo,
            uuid.UUID(conversation_id) if conversation_id else None,
        )  # fmt: skip
        if connection is not None:
            identifier = await connection.fetchval(query, *args)
        else:
            identifier = await self.pool.fetchval(query, *args)
        return int(identifier), undo

    async def list(
        self, limit: int = PAGE_SIZE, before_id: int | None = None, action_prefix: str | None = None
    ) -> list[dict[str, Any]]:
        limit = max(1, min(limit, 200))
        lines = await self.pool.fetch(
            "SELECT a.id, a.ts, a.actor, a.plane, a.action, a.level, a.result, a.conversation_id,"
            " (a.undo_token IS NOT NULL AND a.ts > now() - $4::interval AND NOT EXISTS ("
            "    SELECT 1 FROM audit_log u WHERE u.action = 'audit.undo'"
            "    AND u.params_redacted->>'auditId' = a.id::text)) AS undoable"
            " FROM audit_log a"
            " WHERE ($1::bigint IS NULL OR a.id < $1) AND ($2::text IS NULL OR a.action LIKE"
            "   replace(replace(replace($2::text, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%' ESCAPE '\\')"
            " ORDER BY a.id DESC LIMIT $3",
            before_id, action_prefix, limit, UNDO_WINDOW,
        )  # fmt: skip
        return [
            {
                "id": w["id"], "ts": iso(w["ts"]), "actor": w["actor"], "plane": w["plane"], "action": w["action"],
                "level": w["level"], "result": w["result"],
                "conversationId": str(w["conversation_id"]) if w["conversation_id"] else None,
                "undoable": bool(w["undoable"]),
            }
            for w in lines
        ]  # fmt: skip

    async def verify(self) -> int | None:
        """Funkcja zwraca pierwszy wpis o błędnym skrócie albo łączu (None oznacza, że łańcuch jest poprawny)."""
        return await self.pool.fetchval("SELECT audit_log_verify()")

    async def write_daily_digest(self, directory: str | Path, day: date | None = None) -> Path | None:
        """Zapisuje poza bazą skrót dobowy: liczba wpisów i skrót ostatniego wpisu dnia (UTC)."""
        day = day or datetime.now(UTC).date()
        start = datetime.combine(day, datetime.min.time(), tzinfo=UTC)
        line = await self.pool.fetchrow(
            "SELECT count(*) AS n, (SELECT encode(entry_hash, 'hex') FROM audit_log WHERE ts >= $1 AND ts < $2"
            " ORDER BY chain_seq DESC LIMIT 1) AS last FROM audit_log WHERE ts >= $1 AND ts < $2",
            start, start + timedelta(days=1),
        )  # fmt: skip
        if not line or not line["n"]:
            return None
        path = Path(directory)
        path.mkdir(parents=True, exist_ok=True)
        file = path / f"audit-{day.isoformat()}.sha256"
        temporary = file.with_suffix(".tmp")
        temporary.write_text(f"{line['last']}  entries={line['n']}  day={day.isoformat()}\n", encoding="utf-8")
        temporary.replace(file)
        return file

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
