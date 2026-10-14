-- Danaco Too — schemat bazy (PostgreSQL 18 + pgvector 0.8.1). Plik 1/3: rozszerzenia.
-- Faza C0: schemat tylko opisany; baza nie jest uruchamiana. Podpisano: Danaco Official.
-- Kolejność: 001 → 002 → 003. Migracje przyrostowe: databases/too/migrations/.

CREATE EXTENSION IF NOT EXISTS vector;    -- embedding (ADR-7)
CREATE EXTENSION IF NOT EXISTS pg_trgm;   -- wyszukiwanie hybrydowe (tsvector + trigramy)

-- Ewidencja zastosowanych migracji.
CREATE TABLE IF NOT EXISTS schema_migrations (
    version     text        PRIMARY KEY,
    applied_at  timestamptz NOT NULL DEFAULT now()
);
