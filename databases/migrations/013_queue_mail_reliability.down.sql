-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/013_queue_mail_reliability.down.sql
-- Responsibility:   Implements 013_queue_mail_reliability.down.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl
-- Powrót migracji 0013: usuwa kolumny wysyłki szkiców. Uzupełnione finished_at zadań zostaje (dane, nie schemat).
ALTER TABLE mail_drafts DROP COLUMN IF EXISTS message_id_header;
ALTER TABLE mail_drafts DROP COLUMN IF EXISTS sending_started_at;

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
