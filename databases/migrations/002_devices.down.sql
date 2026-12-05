-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/002_devices.down.sql
-- Responsibility:   Implements 002_devices.down.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl
-- Powrót migracji 0002 (kasuje dane urządzeń; wykonywać tylko świadomie).
DROP TABLE IF EXISTS request_nonces;
DROP TABLE IF EXISTS pairing_codes;
DROP TABLE IF EXISTS devices CASCADE;

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
