-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
-- Powrót migracji 0006 (kasuje lustro decyzji i ustawienia autonomii).
DROP TABLE IF EXISTS autonomy_settings;
DROP TABLE IF EXISTS decisions;
