-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/014_no_autonomous_actions.down.sql
-- Responsibility:   Implements 014_no_autonomous_actions.down.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl
-- Powrót migracji 0014: przywraca poziomy autonomii z migracji 0006 (sprzed ADR-15).
-- Uwaga: samoczynna wysyłka pozostaje usunięta w kodzie (mail.py) niezależnie od danych w tej tabeli.

UPDATE autonomy_settings SET level = 1, locked_max_level = 3 WHERE category IN
    ('*', 'personal_family', 'scheduling', 'acknowledgements');
UPDATE autonomy_settings SET level = 1, locked_max_level = 2 WHERE category = 'work_admin';
UPDATE autonomy_settings SET level = 0, locked_max_level = 0 WHERE category IN
    ('clients_legal', 'finance', 'commitments', 'one_time_codes', 'spam', 'unknown_sender', 'uncertain');

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
