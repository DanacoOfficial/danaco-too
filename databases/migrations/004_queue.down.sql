-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/004_queue.down.sql
-- Responsibility:   Implements 004_queue.down.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl
-- Powrót migracji 0004 (kasuje kolejkę i wysyłkę; wykonywać tylko świadomie).
DROP TABLE IF EXISTS outbox;
DROP TRIGGER IF EXISTS jobs_notify_trg ON jobs;
DROP TABLE IF EXISTS jobs;
DROP FUNCTION IF EXISTS jobs_notify();

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
