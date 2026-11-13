# databases/too/schema

Od fazy „rdzeń” schemat bazy jest definiowany wyłącznie przez migracje w `../migrations/` (idempotentne, numerowane).
Pliki `001`–`003` z fazy „szkielet repozytorium” zostały przeniesione do migracji `0001`, `0002`/`0003`/`0004` i `0005` oraz rozszerzone.
Katalog zostaje na przyszły zrzut stanu docelowego (`pg_dump --schema-only`) wykonywany przy wydaniu.
