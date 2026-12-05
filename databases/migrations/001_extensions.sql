-- Danaco Too — migracja 0001: rozszerzenia i ewidencja migracji (PostgreSQL 18 + pgvector 0.8.1).
-- Idempotentna: bezpiecznie uruchamiana wielokrotnie. Znaczniki {{...}} podstawia danaco_too.migrate.

CREATE EXTENSION IF NOT EXISTS vector;    -- embedding (ADR-7)
CREATE EXTENSION IF NOT EXISTS pg_trgm;   -- wyszukiwanie hybrydowe (tsvector + trigramy)

-- Ewidencja zastosowanych migracji (suma kontrolna pliku wykrywa zmianę zastosowanej migracji).
CREATE TABLE IF NOT EXISTS schema_migrations (
    version     text        PRIMARY KEY,
    applied_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text;
