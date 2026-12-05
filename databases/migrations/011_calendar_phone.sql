-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/011_calendar_phone.sql
-- Responsibility:   Implements 011_calendar_phone.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl

-- Danaco Too — migracja 0011: lustro kalendarza CalDAV i zdarzenia telefonu z Androida (faza C5, część A). Idempotentna.
CREATE TABLE IF NOT EXISTS calendar_events (
    id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uid        text        NOT NULL,
    calendar   text        NOT NULL DEFAULT 'default',
    starts_at  timestamptz NOT NULL,
    ends_at    timestamptz NOT NULL,
    all_day    boolean     NOT NULL DEFAULT false,
    summary    text        NOT NULL DEFAULT '',
    synced_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (calendar, uid, starts_at)
);
CREATE INDEX IF NOT EXISTS calendar_events_time_idx ON calendar_events (starts_at);

-- SMS i nieodebrane połączenia z telefonu. Treść SMS: tylko krótki fragment i nigdy dla kodów jednorazowych.
CREATE TABLE IF NOT EXISTS phone_events (
    id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    device_id    uuid        NOT NULL REFERENCES devices (id),
    external_id  text        NOT NULL,             -- identyfikator zdarzenia z telefonu (idempotencja)
    kind         text        NOT NULL CHECK (kind IN ('sms', 'missed_call')),
    peer         text        NOT NULL,             -- numer albo nazwa kontaktu
    snippet      text,
    occurred_at  timestamptz NOT NULL,
    label        text        NOT NULL CHECK (label IN ('urgent', 'important', 'info', 'noise')),
    category     text        NOT NULL,
    confidence   double precision NOT NULL,
    reasons      jsonb       NOT NULL DEFAULT '[]'::jsonb,
    notified     boolean     NOT NULL DEFAULT false,
    seen         boolean     NOT NULL DEFAULT false,
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (device_id, external_id)
);
CREATE INDEX IF NOT EXISTS phone_events_recent_idx ON phone_events (occurred_at DESC);

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
