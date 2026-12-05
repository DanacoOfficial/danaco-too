-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/013_queue_mail_reliability.sql
-- Responsibility:   Implements 013_queue_mail_reliability.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl

-- Danaco Too — migracja 0013: niezawodność kolejki i poczty (audyt CORE-03, CORE-04). Idempotentna.

-- Wysyłka odporna na ponowienie (CORE-04): znacznik rozpoczęcia wysyłki i własny nagłówek Message-ID szkicu.
-- Ponowione zadanie mail.send najpierw sprawdza w JMAP, czy wiadomość o tym Message-ID została już wysłana.
-- Stany szkicu (CHECK) zostają bez zmian — opisuje je kontrakt.
ALTER TABLE mail_drafts ADD COLUMN IF NOT EXISTS sending_started_at timestamptz;
ALTER TABLE mail_drafts ADD COLUMN IF NOT EXISTS message_id_header text;

-- Zadania zakończone bez finished_at (reclaim_stale odkładał je do `deferred` bez daty) nie podlegały retencji.
-- Jednorazowe uzupełnienie; reguła retencji używa też coalesce(finished_at, run_at, created_at).
UPDATE jobs SET finished_at = coalesce(decided_at, run_at, created_at)
 WHERE state IN ('done', 'failed', 'rejected', 'deferred') AND finished_at IS NULL;

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
