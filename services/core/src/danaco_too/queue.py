"""Kolejka zadań w PostgreSQL (ADR-8): FOR UPDATE SKIP LOCKED, opóźnienie, ponowienia z narastającym odstępem.

Stany: pending_approval → (zatwierdź) queued → running → done | failed | deferred (wyczerpane próby);
pending_approval → (odrzuć) rejected. Zadanie queued trafia do workera dopiero po upływie run_at, więc
opóźnienie po zatwierdzeniu działa jak okno „cofnij” (odrzucenie jest możliwe tylko przed zatwierdzeniem; po
zatwierdzeniu — anulowanie zadania queued przez reject też jest dozwolone do czasu rozpoczęcia).
"""

from __future__ import annotations

import json
from datetime import timedelta
from typing import Any

import asyncpg

from .db import iso
from .errors import ApiError

STANY = ("pending_approval", "queued", "running", "done", "failed", "deferred", "rejected")
BAZOWE_OPOZNIENIE_PONOWIENIA_S = 30
LIMIT_PODSTAWY = 1000


def opis_zadania(w: asyncpg.Record) -> dict[str, Any]:
    return {
        "id": int(w["id"]), "kind": w["kind"], "title": w["title"], "state": w["state"], "runAt": iso(w["run_at"]),
        "attempts": int(w["attempts"]), "maxAttempts": int(w["max_attempts"]), "createdAt": iso(w["created_at"]),
    }  # fmt: skip


class JobQueue:
    def __init__(self, pula: asyncpg.Pool) -> None:
        self.pula = pula

    async def enqueue(
        self, kind: str, payload: dict[str, Any] | None = None, *, title: str | None = None, delay_s: int = 0,
        max_attempts: int = 5, requires_approval: bool = False, created_by: str = "system",
        dedupe_key: str | None = None,
    ) -> asyncpg.Record:  # fmt: skip
        if not kind or len(kind) > 80:
            raise ApiError("E_BAD_REQUEST", "Rodzaj zadania musi mieć od 1 do 80 znaków.")
        if not 0 <= delay_s <= 7 * 86400 or not 1 <= max_attempts <= 20:
            raise ApiError("E_BAD_REQUEST", "Opóźnienie (0–604800 s) lub liczba prób (1–20) poza zakresem.")
        if len(json.dumps(payload or {})) > LIMIT_PODSTAWY * 64:
            raise ApiError("E_BAD_REQUEST", "Parametry zadania są zbyt duże.")
        stan = "pending_approval" if requires_approval else "queued"
        try:
            return await self.pula.fetchrow(
                "INSERT INTO jobs (kind, title, payload, run_at, max_attempts, state, created_by, delay_s, dedupe_key)"
                " VALUES ($1, $2, $3, now() + $4::interval, $5, $6, $7, $8, $9) RETURNING *",
                kind, title[:200] if title else None, payload or {}, timedelta(seconds=0 if requires_approval else delay_s),
                max_attempts, stan, created_by, delay_s, dedupe_key,
            )  # fmt: skip
        except asyncpg.UniqueViolationError as blad:
            raise ApiError("E_CONFLICT", "Takie zadanie już czeka w kolejce.") from blad

    async def get(self, job_id: int) -> asyncpg.Record:
        wiersz = await self.pula.fetchrow("SELECT * FROM jobs WHERE id = $1", job_id)
        if wiersz is None:
            raise ApiError("E_NOT_FOUND")
        return wiersz

    async def list(self, state: str | None = None, limit: int = 50) -> list[asyncpg.Record]:
        if state is not None and state not in STANY:
            raise ApiError("E_BAD_REQUEST", "Nieznany stan zadania.")
        return await self.pula.fetch(
            "SELECT * FROM jobs WHERE ($1::text IS NULL OR state = $1) ORDER BY id DESC LIMIT $2",
            state, max(1, min(limit, 200)),
        )  # fmt: skip

    async def approve(self, job_id: int, by: str) -> asyncpg.Record:
        wiersz = await self.pula.fetchrow(
            "UPDATE jobs SET state = 'queued', run_at = now() + delay_s * interval '1 second', decided_by = $2,"
            " decided_at = now() WHERE id = $1 AND state = 'pending_approval' RETURNING *",
            job_id, by,
        )  # fmt: skip
        if wiersz is None:
            await self.get(job_id)
            raise ApiError("E_CONFLICT", "Zadanie nie czeka na zatwierdzenie.")
        return wiersz

    async def reject(self, job_id: int, by: str) -> asyncpg.Record:
        """Odrzuca zadanie oczekujące albo zatwierdzone, a jeszcze niepobrane przez workera („cofnij”)."""
        wiersz = await self.pula.fetchrow(
            "UPDATE jobs SET state = 'rejected', decided_by = $2, decided_at = now(), finished_at = now()"
            " WHERE id = $1 AND state IN ('pending_approval', 'queued') RETURNING *",
            job_id, by,
        )  # fmt: skip
        if wiersz is None:
            await self.get(job_id)
            raise ApiError("E_CONFLICT", "Zadanie nie może być już odrzucone (jest wykonywane lub zakończone).")
        return wiersz

    async def claim(self, worker_id: str, kinds: list[str] | None = None) -> asyncpg.Record | None:
        """Pobiera jedno gotowe zadanie (SKIP LOCKED): kilku workerów nigdy nie pobierze tego samego."""
        return await self.pula.fetchrow(
            "WITH next AS ("
            "  SELECT id FROM jobs WHERE state = 'queued' AND run_at <= now()"
            "  AND ($2::text[] IS NULL OR kind = ANY($2))"
            "  ORDER BY run_at, id FOR UPDATE SKIP LOCKED LIMIT 1)"
            " UPDATE jobs SET state = 'running', locked_by = $1, locked_at = now(), attempts = jobs.attempts + 1"
            " FROM next WHERE jobs.id = next.id RETURNING jobs.*",
            worker_id, kinds,
        )  # fmt: skip

    async def complete(self, job_id: int) -> None:
        await self.pula.execute(
            "UPDATE jobs SET state = 'done', finished_at = now(), locked_by = NULL, last_error = NULL WHERE id = $1",
            job_id,
        )

    async def fail(self, job_id: int, error: str, *, retry: bool = True) -> str:
        """Błąd wykonania: ponowienie z odstępem 30 s · 2^(próba−1) albo deferred po wyczerpaniu prób."""
        wiersz = await self.pula.fetchrow(
            "UPDATE jobs SET last_error = $2, locked_by = NULL,"
            " state = CASE WHEN NOT $3 THEN 'failed' WHEN attempts >= max_attempts THEN 'deferred' ELSE 'queued' END,"
            " run_at = CASE WHEN $3 AND attempts < max_attempts"
            "   THEN now() + ($4 * power(2, attempts - 1)) * interval '1 second' ELSE run_at END,"
            " finished_at = CASE WHEN $3 AND attempts < max_attempts THEN NULL ELSE now() END"
            " WHERE id = $1 RETURNING state",
            job_id, error[:300], retry, float(BAZOWE_OPOZNIENIE_PONOWIENIA_S),
        )  # fmt: skip
        return wiersz["state"] if wiersz else "unknown"

    async def reclaim_stale(self, timeout_s: int = 600) -> int:
        """Zadania `running` dłużej niż timeout (worker padł) wracają do kolejki albo do listy odłożonych."""
        wiersze = await self.pula.fetch(
            "UPDATE jobs SET last_error = 'przekroczony czas wykonania (worker nie odpowiedział)', locked_by = NULL,"
            " state = CASE WHEN attempts >= max_attempts THEN 'deferred' ELSE 'queued' END,"
            " run_at = now() WHERE state = 'running' AND locked_at < now() - $1::interval RETURNING id",
            timedelta(seconds=timeout_s),
        )
        return len(wiersze)

    async def counts(self) -> dict[str, int]:
        wiersze = await self.pula.fetch("SELECT state, count(*) AS n FROM jobs GROUP BY state")
        return {w["state"]: int(w["n"]) for w in wiersze}
