# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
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

from .db import iso
from .redact import skrot_parametrow, zredaguj

POZIOMY = ("read", "change", "critical")
OKNO_COFNIECIA = timedelta(days=7)


class AuditLog:
    def __init__(self, pula: asyncpg.Pool) -> None:
        self.pula = pula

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
        if level not in POZIOMY:
            raise ValueError(f"nieznany poziom działania: {level}")
        undo = secrets.token_urlsafe(16) if with_undo else None
        zapytanie = (
            "INSERT INTO audit_log (actor, plane, action, level, params_hash, params_redacted, approval_id,"
            " result, undo_token, conversation_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id"
        )
        argumenty = (
            actor, plane, action, level,
            skrot_parametrow(params) if params is not None else None,
            zredaguj(params) if params is not None else None,
            approval_id, result[:200], undo,
            uuid.UUID(conversation_id) if conversation_id else None,
        )  # fmt: skip
        if connection is not None:
            identyfikator = await connection.fetchval(zapytanie, *argumenty)
        else:
            identyfikator = await self.pula.fetchval(zapytanie, *argumenty)
        return int(identyfikator), undo

    async def list(
        self, limit: int = 50, before_id: int | None = None, action_prefix: str | None = None
    ) -> list[dict[str, Any]]:
        limit = max(1, min(limit, 200))
        wiersze = await self.pula.fetch(
            "SELECT a.id, a.ts, a.actor, a.plane, a.action, a.level, a.result, a.conversation_id,"
            " (a.undo_token IS NOT NULL AND a.ts > now() - $4::interval AND NOT EXISTS ("
            "    SELECT 1 FROM audit_log u WHERE u.action = 'audit.undo'"
            "    AND u.params_redacted->>'auditId' = a.id::text)) AS undoable"
            " FROM audit_log a"
            " WHERE ($1::bigint IS NULL OR a.id < $1) AND ($2::text IS NULL OR a.action LIKE"
            "   replace(replace(replace($2::text, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%' ESCAPE '\\')"
            " ORDER BY a.id DESC LIMIT $3",
            before_id, action_prefix, limit, OKNO_COFNIECIA,
        )  # fmt: skip
        return [
            {
                "id": w["id"], "ts": iso(w["ts"]), "actor": w["actor"], "plane": w["plane"], "action": w["action"],
                "level": w["level"], "result": w["result"],
                "conversationId": str(w["conversation_id"]) if w["conversation_id"] else None,
                "undoable": bool(w["undoable"]),
            }
            for w in wiersze
        ]  # fmt: skip

    async def verify(self) -> int | None:
        """Pierwszy wpis o błędnym skrócie albo łączu (None = łańcuch poprawny)."""
        return await self.pula.fetchval("SELECT audit_log_verify()")

    async def write_daily_digest(self, katalog: str | Path, dzien: date | None = None) -> Path | None:
        """Zapisuje poza bazą skrót dobowy: liczba wpisów i skrót ostatniego wpisu dnia (UTC)."""
        dzien = dzien or datetime.now(UTC).date()
        poczatek = datetime.combine(dzien, datetime.min.time(), tzinfo=UTC)
        wiersz = await self.pula.fetchrow(
            "SELECT count(*) AS n, (SELECT encode(entry_hash, 'hex') FROM audit_log WHERE ts >= $1 AND ts < $2"
            " ORDER BY chain_seq DESC LIMIT 1) AS ostatni FROM audit_log WHERE ts >= $1 AND ts < $2",
            poczatek, poczatek + timedelta(days=1),
        )  # fmt: skip
        if not wiersz or not wiersz["n"]:
            return None
        sciezka = Path(katalog)
        sciezka.mkdir(parents=True, exist_ok=True)
        plik = sciezka / f"audit-{dzien.isoformat()}.sha256"
        tymczasowy = plik.with_suffix(".tmp")
        tymczasowy.write_text(f"{wiersz['ostatni']}  wpisow={wiersz['n']}  dzien={dzien.isoformat()}\n", encoding="utf-8")
        tymczasowy.replace(plik)
        return plik
