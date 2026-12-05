-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/003_conversations_memory.sql
-- Responsibility:   Implements 003_conversations_memory.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl

-- Danaco Too — migracja 0003: rozmowy, wiadomości, koszt modelu, pamięć długoterminowa (ADR-7). Idempotentna.
-- {{VECTOR_DIM}} = wymiar osadzeń lokalnych (domyślnie 1024 dla bge-m3); zmiana modelu = nowa migracja + ponowne
-- osadzenie (kolumna embedding_model).

CREATE TABLE IF NOT EXISTS conversations (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id        uuid        REFERENCES devices (id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    title            text,
    model_session_id text        -- identyfikator sesji procesu modelu (--resume)
);
CREATE INDEX IF NOT EXISTS conversations_updated_idx ON conversations (updated_at DESC);

-- Treść wiadomości w osobnej tabeli z własną retencją (PC1 §4.6).
CREATE TABLE IF NOT EXISTS messages (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    seq              bigint      GENERATED ALWAYS AS IDENTITY,
    conversation_id  uuid        NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    role             text        NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content          text        NOT NULL,
    status           text        NOT NULL DEFAULT 'complete' CHECK (status IN ('complete', 'interrupted', 'failed')),
    client_id        text,       -- identyfikator koperty klienta (klucz idempotencji)
    device_id        uuid        REFERENCES devices (id),
    retention_class  text        NOT NULL DEFAULT 'assistant_conversation',
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages (conversation_id, seq);
CREATE UNIQUE INDEX IF NOT EXISTS messages_client_id_uq
    ON messages (conversation_id, client_id) WHERE client_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_retention_idx ON messages (retention_class, created_at);

-- Koszt i zużycie modelu (zdarzenie wyniku procesu Code CLI, PC1 §3 „Koszt”).
CREATE TABLE IF NOT EXISTS model_usage (
    id               bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    conversation_id  uuid        REFERENCES conversations (id) ON DELETE CASCADE,
    message_id       uuid,
    model_label      text        NOT NULL,
    input_tokens     integer     NOT NULL DEFAULT 0,
    output_tokens    integer     NOT NULL DEFAULT 0,
    cache_read_tokens   integer  NOT NULL DEFAULT 0,
    cache_write_tokens  integer  NOT NULL DEFAULT 0,
    cost_usd         numeric(12, 6) NOT NULL DEFAULT 0,
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS model_usage_conversation_idx ON model_usage (conversation_id, created_at);

-- Pamięć (ADR-7).
CREATE TABLE IF NOT EXISTS memory_items (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    kind             text        NOT NULL CHECK (kind IN ('short_term', 'long_term', 'process')),
    source           text        NOT NULL,
    confidence       double precision NOT NULL DEFAULT 1.0 CHECK (confidence BETWEEN 0 AND 1),
    retention_class  text        NOT NULL,
    content          text        NOT NULL,
    embedding_model  text,
    embedding        vector({{VECTOR_DIM}}),
    conversation_id  uuid,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    deleted_at       timestamptz
);
CREATE INDEX IF NOT EXISTS memory_items_fts_idx ON memory_items
    USING gin (to_tsvector('simple', content));
CREATE INDEX IF NOT EXISTS memory_items_trgm_idx ON memory_items
    USING gin (content gin_trgm_ops);
CREATE INDEX IF NOT EXISTS memory_items_embedding_idx ON memory_items
    USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS memory_items_kind_idx ON memory_items (kind, created_at) WHERE deleted_at IS NULL;

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
