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
| 0002 | `devices`, `pairing_codes`, `request_nonces` (ADR-12) |
| 0003 | `conversations`, `messages`, `model_usage`, `memory_items` (ADR-7) |
| 0004 | `jobs` (`SKIP LOCKED`, ADR-8), `outbox` |
| 0005 | `audit_log` (łańcuch skrótów, tylko dopisywanie), `audit_log_verify()` |
| 0006 | `decisions` (lustro eksportu), `autonomy_settings` (z kategoriami PC1 §C5) |

Katalog `../schema/` zawiera opis stanu docelowego; źródłem prawdy są migracje.
