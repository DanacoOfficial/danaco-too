-- Powrót migracji 0004 (kasuje kolejkę i wysyłkę; wykonywać tylko świadomie).
DROP TABLE IF EXISTS outbox;
DROP TRIGGER IF EXISTS jobs_notify_trg ON jobs;
DROP TABLE IF EXISTS jobs;
DROP FUNCTION IF EXISTS jobs_notify();
