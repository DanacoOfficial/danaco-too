-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/004_queue.sql
-- Responsibility:   Implements 004_queue.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl

-- Danaco Too — migracja 0004: kolejka zadań (FOR UPDATE SKIP LOCKED + LISTEN/NOTIFY, ADR-8) i wysyłka z opóźnieniem.
-- Idempotentna.

-- Stany: pending_approval (czeka na zatwierdzenie), queued, running, done, failed (bez ponowień),
-- deferred (wyczerpane próby — lista odłożonych), rejected (odrzucone przez użytkownika).
CREATE TABLE IF NOT EXISTS jobs (
    id            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind          text        NOT NULL,
    title         text,                         -- krótki opis bez treści wiadomości
    payload       jsonb       NOT NULL DEFAULT '{}'::jsonb,
    run_at        timestamptz NOT NULL DEFAULT now(),
    attempts      integer     NOT NULL DEFAULT 0,
    max_attempts  integer     NOT NULL DEFAULT 5,
    locked_by     text,
    locked_at     timestamptz,
    state         text        NOT NULL DEFAULT 'queued'
                  CHECK (state IN ('pending_approval', 'queued', 'running', 'done', 'failed', 'deferred', 'rejected')),
    last_error    text,
    dedupe_key    text,
    created_by    text        NOT NULL DEFAULT 'system',
    delay_s       integer     NOT NULL DEFAULT 0,   -- opóźnienie po zatwierdzeniu („cofnij” w oknie opóźnienia)
    decided_by    text,
    decided_at    timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    finished_at   timestamptz
);
CREATE INDEX IF NOT EXISTS jobs_pickup_idx ON jobs (run_at) WHERE state = 'queued';
CREATE INDEX IF NOT EXISTS jobs_state_idx ON jobs (state, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_dedupe_uq
    ON jobs (dedupe_key) WHERE dedupe_key IS NOT NULL AND state IN ('pending_approval', 'queued', 'running');

-- Powiadomienie o nowym zadaniu do zatwierdzenia lub wykonania.
CREATE OR REPLACE FUNCTION jobs_notify() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('too_jobs', NEW.id::text);
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS jobs_notify_trg ON jobs;
CREATE TRIGGER jobs_notify_trg AFTER INSERT OR UPDATE OF state ON jobs
    FOR EACH ROW WHEN (NEW.state = 'queued') EXECUTE FUNCTION jobs_notify();

-- Wysyłka z opóźnieniem i „cofnij” (PC1 §5.4, ADR-11); logika wysyłki dochodzi w fazie C5.
CREATE TABLE IF NOT EXISTS outbox (
    id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    channel     text        NOT NULL,
    device_id   uuid        REFERENCES devices (id),
    payload     jsonb       NOT NULL,
    send_at     timestamptz NOT NULL,
    expires_at  timestamptz NOT NULL,
    state       text        NOT NULL DEFAULT 'pending'
                CHECK (state IN ('pending', 'sent', 'cancelled', 'expired')),
    undo_token  text
);
CREATE INDEX IF NOT EXISTS outbox_due_idx ON outbox (send_at) WHERE state = 'pending';

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
