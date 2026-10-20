-- Powrót migracji 0014: przywraca poziomy autonomii z migracji 0006 (sprzed ADR-15).
-- Uwaga: samoczynna wysyłka pozostaje usunięta w kodzie (mail.py) niezależnie od danych w tej tabeli.

UPDATE autonomy_settings SET level = 1, locked_max_level = 3 WHERE category IN
    ('*', 'personal_family', 'scheduling', 'acknowledgements');
UPDATE autonomy_settings SET level = 1, locked_max_level = 2 WHERE category = 'work_admin';
UPDATE autonomy_settings SET level = 0, locked_max_level = 0 WHERE category IN
    ('clients_legal', 'finance', 'commitments', 'one_time_codes', 'spam', 'unknown_sender', 'uncertain');
