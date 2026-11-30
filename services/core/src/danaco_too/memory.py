# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Pamięć długoterminowa (decyzja „Pamięć: PostgreSQL 18 + pgvector”): zapis, zmiana, usunięcie z cofnięciem, wyszukiwanie semantyczne (pgvector)."""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any

import asyncpg

from .config import Config
from .db import iso
from .embeddings import Embedder, wektor_tekst
from .errors import ApiError

RODZAJE = ("short_term", "long_term", "process")
KLASY_RETENCJI = {
    "short_term": "memory_short_term",
    "long_term": "memory_long_term",
    "process": "memory_process",
}
OKNO_PRZYWROCENIA = timedelta(days=7)
LIMIT_TRESCI = 8000
KOLUMNY = "id, kind, content, source, confidence, created_at"


def opis_wpisu(w: asyncpg.Record) -> dict[str, Any]:
    wynik = {
        "id": str(w["id"]), "kind": w["kind"], "text": w["content"], "source": w["source"],
        "confidence": float(w["confidence"]), "createdAt": iso(w["created_at"]),
    }  # fmt: skip
    odleglosc = w.get("distance")
    if odleglosc is not None:
        wynik["distance"] = round(float(odleglosc), 6)
    return wynik


class MemoryService:
    def __init__(self, pula: asyncpg.Pool, konfiguracja: Config, embedder: Embedder | None) -> None:
        self.pula = pula
        self.konfiguracja = konfiguracja
        self.embedder = embedder

    def _sprawdz_tresc(self, tekst: str) -> str:
        tekst = tekst.strip()
        if not tekst or len(tekst) > LIMIT_TRESCI:
            raise ApiError("E_BAD_REQUEST", f"Treść wpisu pamięci musi mieć od 1 do {LIMIT_TRESCI} znaków.")
        return tekst

    async def _osadz(self, tekst: str) -> tuple[str | None, str | None]:
        if self.embedder is None:
            return None, None
        wektor = (await self.embedder.embed([tekst]))[0]
        return wektor_tekst(wektor), self.embedder.label

    async def write(
        self, kind: str, text: str, source: str = "user", confidence: float = 1.0,
        retention_class: str | None = None, conversation_id: str | None = None,
    ) -> asyncpg.Record:  # fmt: skip
        if kind not in RODZAJE:
            raise ApiError("E_BAD_REQUEST", "Nieznany rodzaj pamięci.")
        if not 0 <= confidence <= 1:
            raise ApiError("E_BAD_REQUEST", "Pewność musi mieścić się w zakresie 0–1.")
        tresc = self._sprawdz_tresc(text)
        wektor, etykieta = await self._osadz(tresc)
        return await self.pula.fetchrow(
            "INSERT INTO memory_items (kind, source, confidence, retention_class, content, embedding_model,"
            f" embedding, conversation_id) VALUES ($1,$2,$3,$4,$5,$6,$7::text::vector,$8) RETURNING {KOLUMNY}",
            kind, source[:80], confidence, retention_class or KLASY_RETENCJI[kind], tresc, etykieta, wektor,
            uuid.UUID(conversation_id) if conversation_id else None,
        )  # fmt: skip

    async def get(self, item_id: str) -> asyncpg.Record:
        wiersz = await self.pula.fetchrow(
            f"SELECT {KOLUMNY} FROM memory_items WHERE id = $1 AND deleted_at IS NULL",
            _uuid(item_id),
        )
        if wiersz is None:
            raise ApiError("E_NOT_FOUND")
        return wiersz

    async def update(self, item_id: str, text: str | None, confidence: float | None, kind: str | None) -> asyncpg.Record:
        obecny = await self.get(item_id)
        if kind is not None and kind not in RODZAJE:
            raise ApiError("E_BAD_REQUEST", "Nieznany rodzaj pamięci.")
        if confidence is not None and not 0 <= confidence <= 1:
            raise ApiError("E_BAD_REQUEST", "Pewność musi mieścić się w zakresie 0–1.")
        nowa_tresc = self._sprawdz_tresc(text) if text is not None else obecny["content"]
        wektor, etykieta = (await self._osadz(nowa_tresc)) if text is not None else (None, None)
        # Zmiana rodzaju pociąga zmianę klasy retencji — inaczej wpis utknąłby w okresie przechowywania starego rodzaju.
        nowa_klasa = KLASY_RETENCJI[kind] if kind is not None else None
        return await self.pula.fetchrow(
            "UPDATE memory_items SET content = $2, confidence = coalesce($3, confidence), kind = coalesce($4, kind),"
            " retention_class = coalesce($7, retention_class),"
            " embedding = CASE WHEN $5::text IS NULL THEN embedding ELSE $5::text::vector END,"
            " embedding_model = CASE WHEN $5::text IS NULL THEN embedding_model ELSE $6 END,"
            f" updated_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING {KOLUMNY}",
            _uuid(item_id), nowa_tresc, confidence, kind, wektor, etykieta, nowa_klasa,
        )  # fmt: skip

    async def delete(self, item_id: str, hard: bool = False) -> asyncpg.Record:
        """Usunięcie miękkie (do przywrócenia w 7 dni) albo twarde (wektor i tekst, bez cofnięcia)."""
        if hard:
            wiersz = await self.pula.fetchrow(
                f"DELETE FROM memory_items WHERE id = $1 RETURNING {KOLUMNY}", _uuid(item_id)
            )
        else:
            wiersz = await self.pula.fetchrow(
                "UPDATE memory_items SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL"
                f" RETURNING {KOLUMNY}",
                _uuid(item_id),
            )
        if wiersz is None:
            raise ApiError("E_NOT_FOUND")
        return wiersz

    async def restore(self, item_id: str) -> asyncpg.Record:
        """Przywraca usunięty wpis, o ile minęło mniej niż 7 dni od usunięcia."""
        wiersz = await self.pula.fetchrow(
            "UPDATE memory_items SET deleted_at = NULL, updated_at = now()"
            f" WHERE id = $1 AND deleted_at IS NOT NULL AND deleted_at > now() - $2::interval RETURNING {KOLUMNY}",
            _uuid(item_id), OKNO_PRZYWROCENIA,
        )  # fmt: skip
        if wiersz is None:
            raise ApiError("E_NOT_FOUND", "Nie można przywrócić wpisu: wpis nie istnieje, nie był usunięty albo minęło 7 dni.")
        return wiersz

    async def search(self, query: str, limit: int = 10, max_distance: float | None = None) -> tuple[list[asyncpg.Record], str]:
        """Wyszukiwanie semantyczne po indeksie pgvector; bez osadzeń — zapas tekstowy (pg_trgm)."""
        zapytanie = query.strip()
        if not zapytanie:
            raise ApiError("E_BAD_REQUEST", "Zapytanie nie może być puste.")
        limit = max(1, min(limit, 50))
        if self.embedder is None:
            # %, _ i \ w zapytaniu to literały, nie wieloznaczniki ILIKE — escape (operand ILIKE), a tsquery/similarity
            # dostają surowe zapytanie (tam znaki nie są wieloznacznikami)
            wiersze = await self.pula.fetch(
                f"SELECT {KOLUMNY}, NULL::float8 AS distance FROM memory_items"
                " WHERE deleted_at IS NULL AND (content ILIKE '%' ||"
                "     replace(replace(replace($1, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%' ESCAPE '\\'"
                "   OR to_tsvector('simple', content) @@ plainto_tsquery('simple', $1))"
                " ORDER BY similarity(content, $1) DESC, created_at DESC LIMIT $2",
                zapytanie, limit,
            )  # fmt: skip
            return wiersze, "text"
        prog = self.konfiguracja.memory_max_distance if max_distance is None else max_distance
        wektor = wektor_tekst((await self.embedder.embed([zapytanie]))[0])
        wiersze = await self.pula.fetch(
            f"SELECT {KOLUMNY}, distance FROM ("
            f"  SELECT {KOLUMNY}, embedding <=> $1::text::vector AS distance FROM memory_items"
            "   WHERE deleted_at IS NULL AND embedding IS NOT NULL AND embedding_model = $3"
            "   ORDER BY embedding <=> $1::text::vector LIMIT $2"
            ") t WHERE distance <= $4 ORDER BY distance",
            wektor, limit, self.embedder.label, prog,
        )  # fmt: skip
        return wiersze, "semantic"


def _uuid(wartosc: str) -> uuid.UUID:
    try:
        return uuid.UUID(wartosc)
    except ValueError as blad:
        raise ApiError("E_NOT_FOUND") from blad
