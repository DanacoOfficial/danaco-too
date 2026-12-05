# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/queue.py
# Responsibility:   Implements queue.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Kolejka zadań w PostgreSQL (decyzja „Kolejka zadań: PostgreSQL `SKIP LOCKED`”): FOR UPDATE SKIP LOCKED, opóźnienie, ponowienia z narastającym odstępem.

Stany: pending_approval, następnie (zatwierdź) queued, następnie running, następnie done | failed | deferred (wyczerpane próby);
pending_approval, następnie (odrzuć) rejected. Zadanie queued trafia do workera dopiero po upływie run_at, więc
opóźnienie po zatwierdzeniu działa jak okno „cofnij” (odrzucenie jest możliwe tylko przed zatwierdzeniem; po
zatwierdzeniu — anulowanie zadania queued przez reject też jest dozwolone do czasu rozpoczęcia).
"""

from __future__ import annotations

import json
import logging
from datetime import timedelta
from typing import Any

import asyncpg

from .config import DEFAULTS, Config
from .constants import BASE_LIMIT, PAGE_SIZE
from .db import iso
from .errors import ApiError

log = logging.getLogger("danaco_too.queue")

STATES = ("pending_approval", "queued", "running", "done", "failed", "deferred", "rejected")


def task_description(w: asyncpg.Record) -> dict[str, Any]:
    return {
        "id": int(w["id"]), "kind": w["kind"], "title": w["title"], "state": w["state"], "runAt": iso(w["run_at"]),
        "attempts": int(w["attempts"]), "maxAttempts": int(w["max_attempts"]), "createdAt": iso(w["created_at"]),
    }  # fmt: skip


class JobQueue:
    def __init__(
        self, pool: asyncpg.Pool, *, retry_delay_s: int = DEFAULTS.queue_retry_delay_s, reclaim_timeout_s: int = DEFAULTS.queue_reclaim_timeout_s
    ) -> None:
        self.pool = pool
        self.retry_delay_s = retry_delay_s
        self.reclaim_timeout_s = reclaim_timeout_s

    @classmethod
    def from_config(cls, pool: asyncpg.Pool, configuration: Config) -> JobQueue:
        return cls(pool, retry_delay_s=configuration.queue_retry_delay_s, reclaim_timeout_s=configuration.queue_reclaim_timeout_s)

    async def enqueue(
        self, kind: str, payload: dict[str, Any] | None = None, *, title: str | None = None, delay_s: int = 0,
        max_attempts: int = DEFAULTS.queue_max_attempts, requires_approval: bool = False, created_by: str = "system",
        dedupe_key: str | None = None,
    ) -> asyncpg.Record:  # fmt: skip
        if not kind or len(kind) > 80:
            raise ApiError("E_BAD_REQUEST", "Rodzaj zadania musi mieć od 1 do 80 znaków.")
        if not 0 <= delay_s <= 7 * 86400 or not 1 <= max_attempts <= 20:
            raise ApiError("E_BAD_REQUEST", "Opóźnienie (0–604800 s) lub liczba prób (1–20) poza zakresem.")
        if len(json.dumps(payload or {})) > BASE_LIMIT * 64:
            raise ApiError("E_BAD_REQUEST", "Parametry zadania są zbyt duże.")
        state = "pending_approval" if requires_approval else "queued"
        try:
            return await self.pool.fetchrow(
                "INSERT INTO jobs (kind, title, payload, run_at, max_attempts, state, created_by, delay_s, dedupe_key)"
                " VALUES ($1, $2, $3, now() + $4::interval, $5, $6, $7, $8, $9) RETURNING *",
                kind, title[:200] if title else None, payload or {}, timedelta(seconds=0 if requires_approval else delay_s),
                max_attempts, state, created_by, delay_s, dedupe_key,
            )  # fmt: skip
        except asyncpg.UniqueViolationError as error:
            raise ApiError("E_CONFLICT", "Takie zadanie już czeka w kolejce.") from error

    async def get(self, job_id: int) -> asyncpg.Record:
        line = await self.pool.fetchrow("SELECT * FROM jobs WHERE id = $1", job_id)
        if line is None:
            raise ApiError("E_NOT_FOUND")
        return line

    async def list(self, state: str | None = None, limit: int = PAGE_SIZE) -> list[asyncpg.Record]:
        if state is not None and state not in STATES:
            raise ApiError("E_BAD_REQUEST", "Nieznany stan zadania.")
        return await self.pool.fetch(
            "SELECT * FROM jobs WHERE ($1::text IS NULL OR state = $1) ORDER BY id DESC LIMIT $2",
            state, max(1, min(limit, 200)),
        )  # fmt: skip

    async def approve(self, job_id: int, by: str) -> asyncpg.Record:
        line = await self.pool.fetchrow(
            "UPDATE jobs SET state = 'queued', run_at = now() + delay_s * interval '1 second', decided_by = $2,"
            " decided_at = now() WHERE id = $1 AND state = 'pending_approval' RETURNING *",
            job_id, by,
        )  # fmt: skip
        if line is None:
            await self.get(job_id)
            raise ApiError("E_CONFLICT", "Zadanie nie czeka na zatwierdzenie.")
        return line

    async def reject(self, job_id: int, by: str) -> asyncpg.Record:
        """Odrzuca zadanie oczekujące albo zatwierdzone, a jeszcze niepobrane przez workera („cofnij”)."""
        line = await self.pool.fetchrow(
            "UPDATE jobs SET state = 'rejected', decided_by = $2, decided_at = now(), finished_at = now()"
            " WHERE id = $1 AND state IN ('pending_approval', 'queued') RETURNING *",
            job_id, by,
        )  # fmt: skip
        if line is None:
            await self.get(job_id)
            raise ApiError("E_CONFLICT", "Nie można już odrzucić zadania, bo jest wykonywane albo zakończone.")
        return line

    async def claim(self, worker_id: str, kinds: list[str] | None = None) -> asyncpg.Record | None:
        """Pobiera jedno gotowe zadanie (SKIP LOCKED): kilku workerów nigdy nie pobierze tego samego."""
        return await self.pool.fetchrow(
            "WITH next AS ("
            "  SELECT id FROM jobs WHERE state = 'queued' AND run_at <= now()"
            "  AND ($2::text[] IS NULL OR kind = ANY($2))"
            "  ORDER BY run_at, id FOR UPDATE SKIP LOCKED LIMIT 1)"
            " UPDATE jobs SET state = 'running', locked_by = $1, locked_at = now(), attempts = jobs.attempts + 1"
            " FROM next WHERE jobs.id = next.id RETURNING jobs.*",
            worker_id, kinds,
        )  # fmt: skip

    async def complete(self, job_id: int, worker_id: str, attempts: int) -> bool:
        """Kończy zadanie, o ile worker nadal je dzierżawi (running, locked_by, ta sama próba); False = utrata dzierżawy.

        Spóźnione wywołanie workera, któremu zadanie odebrał `reclaim_stale` (i które przejął inny worker), niczego nie zmienia.
        """
        result = await self.pool.execute(
            "UPDATE jobs SET state = 'done', finished_at = now(), locked_by = NULL, last_error = NULL"
            " WHERE id = $1 AND state = 'running' AND locked_by = $2 AND attempts = $3",
            job_id, worker_id, attempts,
        )  # fmt: skip
        if result.rsplit(" ", 1)[-1] == "0":
            log.warning("utrata dzierżawy zadania (complete pominięte)", extra={"job": job_id, "worker": worker_id})
            return False
        return True

    async def fail(self, job_id: int, error: str, *, worker_id: str, attempts: int, retry: bool = True) -> str:
        """Po błędzie wykonania następuje ponowienie z odstępem 30 s · 2^(próba−1) albo deferred po wyczerpaniu prób.

        Działa tylko na zadaniu dzierżawionym przez `worker_id` w próbie `attempts`; przy utracie dzierżawy zwraca "lost".
        """
        line = await self.pool.fetchrow(
            "UPDATE jobs SET last_error = $2, locked_by = NULL,"
            " state = CASE WHEN NOT $3 THEN 'failed' WHEN attempts >= max_attempts THEN 'deferred' ELSE 'queued' END,"
            " run_at = CASE WHEN $3 AND attempts < max_attempts"
            "   THEN now() + ($4 * power(2, attempts - 1)) * interval '1 second' ELSE run_at END,"
            " finished_at = CASE WHEN $3 AND attempts < max_attempts THEN NULL ELSE now() END"
            " WHERE id = $1 AND state = 'running' AND locked_by = $5 AND attempts = $6 RETURNING state",
            job_id, error[:300], retry, float(self.retry_delay_s), worker_id, attempts,
        )  # fmt: skip
        if line is None:
            log.warning("utrata dzierżawy zadania (fail pominięte)", extra={"job": job_id, "worker": worker_id})
            return "lost"
        return line["state"]

    async def heartbeat(self, job_id: int, worker_id: str) -> bool:
        """Odświeża dzierżawę zadania (locked_at), żeby `reclaim_stale` nie odebrał długo trwającego zadania."""
        result = await self.pool.execute(
            "UPDATE jobs SET locked_at = now() WHERE id = $1 AND locked_by = $2 AND state = 'running'", job_id, worker_id
        )
        return result.rsplit(" ", 1)[-1] != "0"

    async def reclaim_stale(self, timeout_s: int | None = None) -> int:
        """Zadania `running` dłużej niż timeout (worker padł) wracają do kolejki albo do listy odłożonych."""
        lines = await self.pool.fetch(
            "UPDATE jobs SET last_error = 'przekroczony czas wykonania (worker nie odpowiedział)', locked_by = NULL,"
            " state = CASE WHEN attempts >= max_attempts THEN 'deferred' ELSE 'queued' END,"
            " finished_at = CASE WHEN attempts >= max_attempts THEN now() ELSE NULL END,"
            " run_at = now() WHERE state = 'running' AND locked_at < now() - $1::interval RETURNING id",
            timedelta(seconds=self.reclaim_timeout_s if timeout_s is None else timeout_s),
        )
        return len(lines)

    async def counts(self) -> dict[str, int]:
        lines = await self.pool.fetch("SELECT state, count(*) AS n FROM jobs GROUP BY state")
        return {w["state"]: int(w["n"]) for w in lines}

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
