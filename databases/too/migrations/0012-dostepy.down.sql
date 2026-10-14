-- Powrót migracji 0012 (kasuje sejf dostępów wraz z zaszyfrowanymi wartościami; wykonywać tylko świadomie).
DROP TABLE IF EXISTS credentials;
