-- Powrót migracji 0001: usuwa tylko ewidencję pomocniczą; rozszerzeń nie usuwa (mogą być używane przez inne bazy).
ALTER TABLE schema_migrations DROP COLUMN IF EXISTS checksum;
