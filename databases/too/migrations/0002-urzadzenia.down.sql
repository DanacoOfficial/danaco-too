-- Powrót migracji 0002 (kasuje dane urządzeń; wykonywać tylko świadomie).
DROP TABLE IF EXISTS request_nonces;
DROP TABLE IF EXISTS pairing_codes;
DROP TABLE IF EXISTS devices CASCADE;
