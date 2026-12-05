-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
-- Powrót migracji 0003 (kasuje rozmowy, koszty i pamięć; wykonywać tylko świadomie).
DROP TABLE IF EXISTS memory_items;
DROP TABLE IF EXISTS model_usage;
DROP TABLE IF EXISTS messages;
DROP TABLE IF EXISTS conversations CASCADE;
