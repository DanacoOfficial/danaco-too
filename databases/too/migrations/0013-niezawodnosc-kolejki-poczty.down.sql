-- Powrót migracji 0013: usuwa kolumny wysyłki szkiców. Uzupełnione finished_at zadań zostaje (dane, nie schemat).
ALTER TABLE mail_drafts DROP COLUMN IF EXISTS message_id_header;
ALTER TABLE mail_drafts DROP COLUMN IF EXISTS sending_started_at;
