-- Powrót migracji 0003 (kasuje rozmowy, koszty i pamięć; wykonywać tylko świadomie).
DROP TABLE IF EXISTS memory_items;
DROP TABLE IF EXISTS model_usage;
DROP TABLE IF EXISTS messages;
DROP TABLE IF EXISTS conversations CASCADE;
