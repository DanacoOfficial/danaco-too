-- Powrót migracji 0010 (kasuje metadane poczty i szkice; wykonywać tylko świadomie).
DROP TABLE IF EXISTS mail_drafts;
DROP TABLE IF EXISTS mail_messages;
