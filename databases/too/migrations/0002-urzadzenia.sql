-- Danaco Too — plik 2/3: tabele bazowe (urządzenia, rozmowy, pamięć, kolejka, wysyłka z opóźnieniem).
-- Nazwy kolumn po angielsku, zgodnie z PC1 (ADR-7, ADR-8, ADR-12, rozdz. 5.4).

-- Rejestr urządzeń (ADR-12).
CREATE TABLE devices (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    type        text        NOT NULL CHECK (type IN ('android', 'windows', 'browser')),
    name        text        NOT NULL,
    public_key  text        NOT NULL,
    level       text        NOT NULL CHECK (level IN ('full', 'browser')),
    role        text        NOT NULL DEFAULT 'none' CHECK (role IN ('none', 'sms_gateway')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    last_seen   timestamptz,
    revoked_at  timestamptz
);
-- Jedno urządzenie z rolą bramki SMS naraz (ADR-11).
CREATE UNIQUE INDEX devices_one_sms_gateway
    ON devices (role) WHERE role = 'sms_gateway' AND revoked_at IS NULL;

-- Kody rejestracji: tylko skrót, 10 minut ważności, jednorazowe.
CREATE TABLE pairing_codes (
    code_hash   bytea       PRIMARY KEY,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    device_id   uuid        REFERENCES devices (id)
);

-- Rozmowy i wiadomości (treść w osobnej tabeli z własną retencją; PC1 §4.6).
CREATE TABLE conversations (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id   uuid        REFERENCES devices (id),
    created_at  timestamptz NOT NULL DEFAULT now(),
    title       text
);

CREATE TABLE messages (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id  uuid        NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    role             text        NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content          text        NOT NULL,
    retention_class  text        NOT NULL DEFAULT 'assistant_conversation',
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_conversation_idx ON messages (conversation_id, created_at);

-- Pamięć (ADR-7). Wymiar wektora 1024 odpowiada kandydatowi bge-m3 [DO WERYFIKACJI po wyborze modelu];
-- zmiana modelu = nowa migracja + ponowne osadzenie (kolumna embedding_model).
CREATE TABLE memory_items (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    kind             text        NOT NULL CHECK (kind IN ('short_term', 'long_term', 'process')),
    source           text        NOT NULL,
    confidence       real        NOT NULL DEFAULT 1.0 CHECK (confidence BETWEEN 0 AND 1),
    retention_class  text        NOT NULL,
    content          text        NOT NULL,
    embedding_model  text,
    embedding        vector(1024),
    created_at       timestamptz NOT NULL DEFAULT now(),
    deleted_at       timestamptz
);
CREATE INDEX memory_items_fts_idx ON memory_items
    USING gin (to_tsvector('simple', content));
CREATE INDEX memory_items_trgm_idx ON memory_items
    USING gin (content gin_trgm_ops);
CREATE INDEX memory_items_embedding_idx ON memory_items
    USING hnsw (embedding vector_cosine_ops);

-- Kolejka zadań: FOR UPDATE SKIP LOCKED + LISTEN/NOTIFY (ADR-8).
CREATE TABLE jobs (
    id            bigserial   PRIMARY KEY,
    kind          text        NOT NULL,
    payload       jsonb       NOT NULL DEFAULT '{}'::jsonb,
    run_at        timestamptz NOT NULL DEFAULT now(),
    attempts      integer     NOT NULL DEFAULT 0,
    max_attempts  integer     NOT NULL DEFAULT 5,
    locked_by     text,
    state         text        NOT NULL DEFAULT 'queued'
                  CHECK (state IN ('queued', 'running', 'done', 'failed', 'deferred'))
);
CREATE INDEX jobs_pickup_idx ON jobs (run_at) WHERE state = 'queued';

-- Wysyłka z opóźnieniem i „cofnij” (PC1 §5.4, ADR-11).
CREATE TABLE outbox (
    id          bigserial   PRIMARY KEY,
    channel     text        NOT NULL,
    device_id   uuid        REFERENCES devices (id),
    payload     jsonb       NOT NULL,
    send_at     timestamptz NOT NULL,
    expires_at  timestamptz NOT NULL,
    state       text        NOT NULL DEFAULT 'pending'
                CHECK (state IN ('pending', 'sent', 'cancelled', 'expired')),
    undo_token  text
);
CREATE INDEX outbox_due_idx ON outbox (send_at) WHERE state = 'pending';
