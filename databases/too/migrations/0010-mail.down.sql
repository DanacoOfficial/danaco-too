-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
-- Powrót migracji 0010 (kasuje metadane poczty i szkice; wykonywać tylko świadomie).
DROP TABLE IF EXISTS mail_drafts;
DROP TABLE IF EXISTS mail_messages;
