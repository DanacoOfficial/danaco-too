-- Powrót migracji 0011 (kasuje lustro kalendarza i zdarzenia telefonu; wykonywać tylko świadomie).
DROP TABLE IF EXISTS phone_events;
DROP TABLE IF EXISTS calendar_events;
