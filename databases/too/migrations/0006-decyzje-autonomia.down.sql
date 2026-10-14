-- Powrót migracji 0006 (kasuje lustro decyzji i ustawienia autonomii).
DROP TABLE IF EXISTS autonomy_settings;
DROP TABLE IF EXISTS decisions;
