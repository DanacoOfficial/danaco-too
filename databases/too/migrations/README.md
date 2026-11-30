<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# databases/too/migrations

Migracje SQL rdzenia — jedyne źródło schematu bazy (PostgreSQL 18 + pgvector 0.8.1).

| Zasada | Treść |
|---|---|
| Nazwa | `NNNN-opis.sql` (kolejność numeryczna); powrót: `NNNN-opis.down.sql` |
| Idempotencja | każdy plik można uruchomić ponownie bez błędu (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP TRIGGER IF EXISTS`) |
| Znaczniki | `{{VECTOR_DIM}}` (wymiar osadzeń, domyślnie 1024 — bge-m3), `{{DEFAULT_AUTONOMY}}` (0–3, domyślnie 1) podstawia `danaco_too.migrate` |
| Ewidencja | tabela `schema_migrations` (wersja + suma kontrolna pliku); zmiana zastosowanej migracji kończy się błędem |
| Uruchomienie | `python -m danaco_too.migrate up` (stan: `status`, powrót ostatniej: `down`) |

| Migracja | Zawartość |
|---|---|
| 0001 | rozszerzenia `vector`, `pg_trgm`; `schema_migrations` |
| 0002 | `devices`, `pairing_codes`, `request_nonces` (decyzja „Uwierzytelnienie urządzeń”) |
| 0003 | `conversations`, `messages`, `model_usage`, `memory_items` (decyzja „Pamięć: PostgreSQL 18 + pgvector”) |
| 0004 | `jobs` (`SKIP LOCKED`, decyzja „Kolejka zadań: PostgreSQL `SKIP LOCKED`”), `outbox` |
| 0005 | `audit_log` (łańcuch skrótów, tylko dopisywanie), `audit_log_verify()` |
| 0006 | `decisions` (lustro eksportu), `autonomy_settings` |
| 0010 | `mail_messages`, `mail_drafts` (poczta JMAP, szkice z kolejką zatwierdzeń) |
| 0011 | `calendar_events` (lustro CalDAV), `phone_events` (SMS i nieodebrane połączenia) |
| 0012 | `credentials` (sejf „Dostępy”: AES-256-GCM w `encrypted_payload`, klucz poza bazą) |
| 0013 | `mail_drafts.sending_started_at`, `mail_drafts.message_id_header` (wysyłka odporna na ponowienie); uzupełnienie `jobs.finished_at` |
| 0014 | `autonomy_settings`: poziom i górna granica 0 dla wszystkich kategorii (bez samoczynnych działań modelu) |
