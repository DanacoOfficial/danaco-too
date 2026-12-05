-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/010_mail.sql
-- Responsibility:   Implements 010_mail.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl

-- Danaco Too — migracja 0010: poczta (faza C5, część A). Idempotentna.
-- Przechowujemy metadane i krótki fragment; pełna treść jest pobierana z JMAP tylko na czas szkicu.
-- Wiadomości z kodami jednorazowymi nie mają zapisanej treści (snippet = NULL).
CREATE TABLE IF NOT EXISTS mail_messages (
    id            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account       text        NOT NULL,            -- nazwa skrzynki (np. dnaharnowicz)
    jmap_id       text        NOT NULL,
    thread_id     text        NOT NULL DEFAULT '',
    message_id    text        NOT NULL DEFAULT '', -- nagłówek Message-ID
    from_addr     text        NOT NULL DEFAULT '',
    from_name     text        NOT NULL DEFAULT '',
    subject       text        NOT NULL DEFAULT '',
    snippet       text,
    received_at   timestamptz NOT NULL,
    is_read       boolean     NOT NULL DEFAULT false,
    label         text        NOT NULL CHECK (label IN ('urgent', 'important', 'info', 'noise')),
    category      text        NOT NULL,
    confidence    double precision NOT NULL,
    reasons       jsonb       NOT NULL DEFAULT '[]'::jsonb,
    classified_by text        NOT NULL DEFAULT 'rules',
    notified      boolean     NOT NULL DEFAULT false,
    first_seen_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (account, jmap_id)
);
CREATE INDEX IF NOT EXISTS mail_messages_recent_idx ON mail_messages (received_at DESC);
CREATE INDEX IF NOT EXISTS mail_messages_unread_idx ON mail_messages (label, received_at DESC) WHERE NOT is_read;

-- Szkice odpowiedzi. state: pending_approval (poziom 1) | scheduled (poziom 2–3, wysyłka po opóźnieniu) |
-- sent | cancelled | failed | blocked (kategoria wyłączona w chwili wysyłki) | summary_only (bez szkicu).
CREATE TABLE IF NOT EXISTS mail_drafts (
    id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    message_id  bigint      NOT NULL REFERENCES mail_messages (id) ON DELETE CASCADE,
    account     text        NOT NULL,
    to_addr     text        NOT NULL,
    subject     text        NOT NULL,
    body        text        NOT NULL,
    category    text        NOT NULL,
    level       smallint    NOT NULL,
    labeled     boolean     NOT NULL DEFAULT false,
    state       text        NOT NULL CHECK (state IN ('pending_approval', 'scheduled', 'sent', 'cancelled', 'failed', 'blocked')),
    job_id      bigint      REFERENCES jobs (id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    sent_at     timestamptz
);
CREATE INDEX IF NOT EXISTS mail_drafts_state_idx ON mail_drafts (state, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS mail_drafts_open_uq ON mail_drafts (message_id) WHERE state IN ('pending_approval', 'scheduled');

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
