# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/memory.py
# Responsibility:   Implements memory.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Pamięć długoterminowa (decyzja „Pamięć: PostgreSQL 18 + pgvector”): zapis, zmiana, usunięcie z cofnięciem, wyszukiwanie semantyczne (pgvector)."""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any

import asyncpg

from .config import Config
from .constants import CONTENT_LIMIT, SEARCH_RESULT_LIMIT
from .db import iso
from .embeddings import Embedder, vector_text
from .errors import ApiError

KINDS = ("short_term", "long_term", "process")
RETENTION_CLASSES = {
    "short_term": "memory_short_term",
    "long_term": "memory_long_term",
    "process": "memory_process",
}
RESTORE_WINDOW = timedelta(days=7)
COLUMNS = "id, kind, content, source, confidence, created_at"


def entry_description(w: asyncpg.Record) -> dict[str, Any]:
    result = {
        "id": str(w["id"]), "kind": w["kind"], "text": w["content"], "source": w["source"],
        "confidence": float(w["confidence"]), "createdAt": iso(w["created_at"]),
    }  # fmt: skip
    distance = w.get("distance")
    if distance is not None:
        result["distance"] = round(float(distance), 6)
    return result


class MemoryService:
    def __init__(self, pool: asyncpg.Pool, configuration: Config, embedder: Embedder | None) -> None:
        self.pool = pool
        self.configuration = configuration
        self.embedder = embedder

    def _check_content(self, text: str) -> str:
        text = text.strip()
        if not text or len(text) > CONTENT_LIMIT:
            raise ApiError("E_BAD_REQUEST", f"Treść wpisu pamięci musi mieć od 1 do {CONTENT_LIMIT} znaków.")
        return text

    async def _embed(self, text: str) -> tuple[str | None, str | None]:
        if self.embedder is None:
            return None, None
        vector = (await self.embedder.embed([text]))[0]
        return vector_text(vector), self.embedder.label

    async def write(
        self, kind: str, text: str, source: str = "user", confidence: float = 1.0,
        retention_class: str | None = None, conversation_id: str | None = None,
    ) -> asyncpg.Record:  # fmt: skip
        if kind not in KINDS:
            raise ApiError("E_BAD_REQUEST", "Nieznany rodzaj pamięci.")
        if not 0 <= confidence <= 1:
            raise ApiError("E_BAD_REQUEST", "Pewność musi mieścić się w zakresie 0–1.")
        content = self._check_content(text)
        vector, label = await self._embed(content)
        return await self.pool.fetchrow(
            "INSERT INTO memory_items (kind, source, confidence, retention_class, content, embedding_model,"
            f" embedding, conversation_id) VALUES ($1,$2,$3,$4,$5,$6,$7::text::vector,$8) RETURNING {COLUMNS}",
            kind, source[:80], confidence, retention_class or RETENTION_CLASSES[kind], content, label, vector,
            uuid.UUID(conversation_id) if conversation_id else None,
        )  # fmt: skip

    async def get(self, item_id: str) -> asyncpg.Record:
        line = await self.pool.fetchrow(
            f"SELECT {COLUMNS} FROM memory_items WHERE id = $1 AND deleted_at IS NULL",
            _uuid(item_id),
        )
        if line is None:
            raise ApiError("E_NOT_FOUND")
        return line

    async def update(self, item_id: str, text: str | None, confidence: float | None, kind: str | None) -> asyncpg.Record:
        current = await self.get(item_id)
        if kind is not None and kind not in KINDS:
            raise ApiError("E_BAD_REQUEST", "Nieznany rodzaj pamięci.")
        if confidence is not None and not 0 <= confidence <= 1:
            raise ApiError("E_BAD_REQUEST", "Pewność musi mieścić się w zakresie 0–1.")
        new_content = self._check_content(text) if text is not None else current["content"]
        vector, label = (await self._embed(new_content)) if text is not None else (None, None)
        # Zmiana rodzaju pociąga zmianę klasy retencji — inaczej wpis utknąłby w okresie przechowywania starego rodzaju.
        new_class = RETENTION_CLASSES[kind] if kind is not None else None
        return await self.pool.fetchrow(
            "UPDATE memory_items SET content = $2, confidence = coalesce($3, confidence), kind = coalesce($4, kind),"
            " retention_class = coalesce($7, retention_class),"
            " embedding = CASE WHEN $5::text IS NULL THEN embedding ELSE $5::text::vector END,"
            " embedding_model = CASE WHEN $5::text IS NULL THEN embedding_model ELSE $6 END,"
            f" updated_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING {COLUMNS}",
            _uuid(item_id), new_content, confidence, kind, vector, label, new_class,
        )  # fmt: skip

    async def delete(self, item_id: str, hard: bool = False) -> asyncpg.Record:
        """Usunięcie jest miękkie (do przywrócenia w 7 dni) albo twarde (wektor i tekst, bez cofnięcia)."""
        if hard:
            line = await self.pool.fetchrow(
                f"DELETE FROM memory_items WHERE id = $1 RETURNING {COLUMNS}", _uuid(item_id)
            )
        else:
            line = await self.pool.fetchrow(
                "UPDATE memory_items SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL"
                f" RETURNING {COLUMNS}",
                _uuid(item_id),
            )
        if line is None:
            raise ApiError("E_NOT_FOUND")
        return line

    async def restore(self, item_id: str) -> asyncpg.Record:
        """Przywraca usunięty wpis, o ile minęło mniej niż 7 dni od usunięcia."""
        line = await self.pool.fetchrow(
            "UPDATE memory_items SET deleted_at = NULL, updated_at = now()"
            f" WHERE id = $1 AND deleted_at IS NOT NULL AND deleted_at > now() - $2::interval RETURNING {COLUMNS}",
            _uuid(item_id), RESTORE_WINDOW,
        )  # fmt: skip
        if line is None:
            raise ApiError("E_NOT_FOUND", "Nie można przywrócić wpisu: wpis nie istnieje, nie był usunięty albo minęło 7 dni.")
        return line

    async def search(self, query: str, limit: int = SEARCH_RESULT_LIMIT, max_distance: float | None = None) -> tuple[list[asyncpg.Record], str]:
        """Wyszukiwanie semantyczne działa po indeksie pgvector; bez osadzeń używa zapasu tekstowego (pg_trgm)."""
        query = query.strip()
        if not query:
            raise ApiError("E_BAD_REQUEST", "Zapytanie nie może być puste.")
        limit = max(1, min(limit, 50))
        if self.embedder is None:
            # Znaki %, _ i \ w zapytaniu to literały, nie wieloznaczniki ILIKE — escape (operand ILIKE), a tsquery/similarity
            # dostają surowe zapytanie (tam znaki nie są wieloznacznikami).
            lines = await self.pool.fetch(
                f"SELECT {COLUMNS}, NULL::float8 AS distance FROM memory_items"
                " WHERE deleted_at IS NULL AND (content ILIKE '%' ||"
                "     replace(replace(replace($1, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%' ESCAPE '\\'"
                "   OR to_tsvector('simple', content) @@ plainto_tsquery('simple', $1))"
                " ORDER BY similarity(content, $1) DESC, created_at DESC LIMIT $2",
                query, limit,
            )  # fmt: skip
            return lines, "text"
        threshold = self.configuration.memory_max_distance if max_distance is None else max_distance
        vector = vector_text((await self.embedder.embed([query]))[0])
        lines = await self.pool.fetch(
            f"SELECT {COLUMNS}, distance FROM ("
            f"  SELECT {COLUMNS}, embedding <=> $1::text::vector AS distance FROM memory_items"
            "   WHERE deleted_at IS NULL AND embedding IS NOT NULL AND embedding_model = $3"
            "   ORDER BY embedding <=> $1::text::vector LIMIT $2"
            ") t WHERE distance <= $4 ORDER BY distance",
            vector, limit, self.embedder.label, threshold,
        )  # fmt: skip
        return lines, "semantic"


def _uuid(value: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError as error:
        raise ApiError("E_NOT_FOUND") from error

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
