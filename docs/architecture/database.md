<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/architecture/database.md -->
<!-- Responsibility:   Documents database.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Baza danych rdzenia

Migracje SQL w `databases/migrations` są jedynym źródłem schematu bazy rdzenia (PostgreSQL 18 + pgvector 0.8.1). Repozytorium nie zawiera danych bazy.

| Zasada | Treść |
|---|---|
| Nazwa pliku | `NNN_description.sql` (trzy cyfry, kolejność numeryczna, małe litery i podkreślenia w opisie); plik powrotu: `NNN_description.down.sql` |
| Idempotencja | każdy plik można uruchomić ponownie bez błędu (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP TRIGGER IF EXISTS`) |
| Znaczniki | `{{VECTOR_DIM}}` (wymiar osadzeń, domyślnie 1024 — bge-m3) i `{{DEFAULT_AUTONOMY}}` (0–3, domyślnie 1) podstawia `danaco_too.migrate` |
| Ewidencja | tabela `schema_migrations` (`version` = nazwa pliku bez `.sql`, `checksum` = SHA-256 treści); zmiana zastosowanej migracji kończy się błędem |
| Zmiana nazwy pliku | wpis ewidencji o tym samym numerze i tej samej sumie kontrolnej dostaje nową nazwę przy następnym `up`, bez ponownego stosowania |
| Uruchomienie | `python -m danaco_too.migrate up` (stan: `status`, powrót ostatniej: `down`); na serwerze robi to `deploy/steps/activate-server` przed restartem jednostek |

| Migracja | Zawartość |
|---|---|
| `001_extensions` | rozszerzenia `vector`, `pg_trgm`; `schema_migrations` |
| `002_devices` | `devices`, `pairing_codes`, `request_nonces` (uwierzytelnianie urządzeń) |
| `003_conversations_memory` | `conversations`, `messages`, `model_usage`, `memory_items` (pamięć: PostgreSQL 18 + pgvector) |
| `004_queue` | `jobs` (`SKIP LOCKED`), `outbox` |
| `005_audit` | `audit_log` (łańcuch skrótów, tylko dopisywanie), `audit_log_verify()` |
| `006_decisions_autonomy` | `decisions` (mirror eksportu), `autonomy_settings` |
| `010_mail` | `mail_messages`, `mail_drafts` (poczta JMAP, szkice z kolejką zatwierdzeń) |
| `011_calendar_phone` | `calendar_events` (mirror CalDAV), `phone_events` (SMS i nieodebrane połączenia) |
| `012_access_vault` | `credentials` (magazyn poświadczeń dostępów: AES-256-GCM w `encrypted_payload`, klucz poza bazą) |
| `013_queue_mail_reliability` | `mail_drafts.sending_started_at`, `mail_drafts.message_id_header` (wysyłka odporna na ponowienie); uzupełnienie `jobs.finished_at` |
| `014_no_autonomous_actions` | `autonomy_settings`: poziom i górna granica 0 dla wszystkich kategorii (bez samoczynnych działań modelu) |

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
