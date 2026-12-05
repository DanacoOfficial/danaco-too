<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           services/core/README.md -->
<!-- Responsibility:   Documents README.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# services/core — rdzeń Danaco Too

Rdzeń (Python ≥ 3.13, Starlette + uvicorn, `asyncpg`, `pydantic`): rejestr i uwierzytelnienie urządzeń, rozmowy ze strumieniem
odpowiedzi modelu, kanał zdarzeń WebSocket i SSE, pamięć (PostgreSQL 18 + pgvector), kolejka zadań (`SKIP LOCKED`),
integracja eksportów decyzji i zleceń, adapter agentów w tle, moduł zasad, dziennik audytowy. Pakiet: `danaco_too` (`src/danaco_too/`).

## Uruchomienie

```bash
tools/setup-venv.sh                                   # .venv z zależnościami (na nexusie: uv, Python 3.13)
export PYTHONPATH=packages/python:services/core/src   # pakiet kontraktu + rdzeń
export DANACO_TOO_PG_HOST=/ścieżka/do/gniazda DANACO_TOO_PG_PORT=5432 DANACO_TOO_PG_USER=danaco-too DANACO_TOO_PG_DATABASE=too
python -m danaco_too.migrate up                       # migracje (idempotentne); status | down
python -m danaco_too                                  # API + WS na 127.0.0.1:18481
python -m danaco_too_worker                           # worker kolejki: JEDEN proces produkcyjny (osobna jednostka, services/worker)
python -m danaco_too.worker                           # tylko diagnostyka: obsługi domyślne; nie uruchamiać równolegle z powyższym
python -m danaco_too.retention [--dry-run]            # retencja (jednostka danaco-too-retention, timer 03:30 UTC)
python -m danaco_too.admin pair | devices | revoke <id> | audit-verify   # konsola lokalna (gniazdo bazy)
```

Pierwsze urządzenie: `python -m danaco_too.admin pair` wypisuje kod (10 znaków, ważny 10 minut, jednorazowy); Danaco Official
przepisuje go na urządzenie, które rejestruje się na `POST /api/devices/registration`. Kolejne kody wystawia zarejestrowane
urządzenie poziomu `full` (`POST /api/devices/pairing`).

## Konfiguracja

Kolejność: wartości domyślne, potem plik JSON (`DANACO_TOO_CONFIG`), potem plik `environment.env` (`DANACO_TOO_ENV_FILE`), potem zmienne
środowiska `DANACO_TOO_<NAZWA>` (jednostka systemd czyta `environment.env` przez `EnvironmentFile`). Środowisko czyta wyłącznie
`src/danaco_too/config.py`: lista `OPTIONS` zawiera każdą opcję (pole `Config`, zmienna, opis), typ i wartość domyślną wyznacza pole, a wszystkie
zmienne są opisane w `.env.example` (test `tests/test_config.py` sprawdza zgodność w obie strony). Zła wartość kończy start błędem `ConfigError`
z nazwą zmiennej (bez wartości); nieznana zmienna `DANACO_TOO_*` jest zgłaszana w dzienniku; worker wymaga `PG_HOST` albo `PG_DSN`.
Stałe limity kontraktu API leżą w `src/danaco_too/constants.py`. Poniższa tabela opisuje wybrane opcje przedrostka `DANACO_TOO_`.

| Zmienna | Znaczenie | Domyślnie |
|---|---|---|
| `HOST`, `PORT`, `LOG_LEVEL` | nasłuch i poziom dziennika technicznego | `127.0.0.1`, `18481`, `INFO` |
| `PG_HOST` / `PG_DSN`, `PG_PORT`, `PG_USER`, `PG_DATABASE` | PostgreSQL przez gniazdo w katalogu projektu (bez TCP); rola mapowana `pg_ident`; hasło tylko `PG_PASSWORD` z pliku 0600 | brak, `5432`, —, `too` |
| `VECTOR_DIM` | wymiar osadzeń (podstawiany do migracji 0003); zmiana modelu = nowa migracja + ponowne osadzenie | `1024` (bge-m3) |
| `EMBEDDER`, `EMBEDDING_URL`, `EMBEDDING_MODEL` | `none` (zapas tekstowy) · `hash` (tylko próby) · `http` (lokalna usługa osadzeń) | `none`, —, `bge-m3` |
| `DEFAULT_AUTONOMY` | domyślny poziom autonomii 0–3 (migracja 0006) | `1` |
| `DECISIONS_DIR`, `ORDERS_DIR` | eksporty `work-decisions/*.json` i `work-orders/*.json` (tylko odczyt) | `/danaco-nexus/danaco-cache/system/…` |
| `SYNC_INTERVAL_S` | pętla obserwatora (decyzje, zlecenia, zadania utknięte); `0` = wyłączona | `5` |
| `MODEL_MODE`, `MODEL_COMMAND`, `MODEL_PLACE`, `MODEL_TIMEOUT_S` | wariant B: `cli` uruchamia proces miejsca `danaco-too/voice`; `MODEL_COMMAND` (JSON) nadpisuje polecenie (mock-model) | `off`, —, `danaco-too/voice`, `120` |
| `AGENTS_MODE`, `AGENTS_MODULE_DIR`, `AGENTS_SESSION` | `background` łączy `agenci_w_tle` | `off` |
| `SIGNATURE_WINDOW_S`, `NONCE_TTL_S`, `PAIRING_TTL_S` | okno czasu podpisu, ważność nonce (≥ 2× okno), ważność kodu | `120`, `300`, `600` |
| `HEARTBEAT_S`, `REAUTH_INTERVAL_S`, `REAUTH_TIMEOUT_S`, `SUBSCRIBER_QUEUE_LIMIT`, `EVENT_BUFFER` | kanał zdarzeń (decyzja „Kanał: WebSocket + SSE/HTTP”) | `10`, `900`, `30`, `256`, `2000` |
| `RETENTION_*_DAYS`, `AUDIT_DIGEST_DIR` | okresy retencji i katalog skrótów dobowych audytu | patrz `config.py` |

## Uwierzytelnienie urządzeń (decyzja „Uwierzytelnienie urządzeń”)

Klucz Ed25519 (32 bajty, Base64). Każde żądanie niesie nagłówki `X-Too-Device`, `X-Too-Timestamp` (sekundy Unix, okno ±120 s),
`X-Too-Nonce` (16–64 znaków `[A-Za-z0-9_-]`, jednorazowy), `X-Too-Signature` (Base64) — podpis nad tekstem (wiersze rozdzielone `\n`):
`DANACO-TOO-V1`, METODA, cel żądania (ścieżka z zapytaniem dokładnie jak w linii żądania), SHA-256 ciała (hex), czas, nonce, deviceId.
Rejestracja podpisuje w polu deviceId wartość `register` kluczem z ciała (dowód posiadania). Gniazdo WebSocket: wyzwanie
`auth.challenge`, następnie odpowiedź `auth.response` (podpis `DANACO-TOO-WS-V1\n<nonce>\n<deviceId>`), ponawiane co 15 minut.
Odświeżenie klucza: `POST /api/devices/key` z dowodem posiadania nowego klucza (`DANACO-TOO-KEY-V1\n<deviceId>\n<new key>`).
Klient referencyjny: `danaco_too.auth.DeviceKey`.

## Trasy HTTP

Źródłem prawdy jest `contracts/schemas/contract.json` (zdarzenia z polem `route`); test `tests/integration/contract/test_routes_contract.py` kontroluje zgodność.

| Obszar | Trasy |
|---|---|
| zdrowie | `GET /api/health` (bez podpisu) |
| urządzenia | `POST /api/devices/registration` (kod + dowód klucza), `POST …/pairing`, `GET /api/devices`, `POST …/key`, `POST …/{id}/revoke` |
| rozmowy | `POST /api/conversations`, `GET /api/conversations`, `POST`/`GET /api/conversations/{id}/messages` (`po`, `limit`), `POST /api/commands` (koperta `chat.message`, id = klucz idempotencji) |
| pamięć | `POST /api/memory`, `PUT`/`DELETE /api/memory/{id}` (`hard=1` = usunięcie twarde), `GET /api/memory/search` (`q`, `limit`, `maxDistance`) |
| kolejka | `GET`/`POST /api/queue`, `POST /api/queue/{id}/approve`, `…/reject` |
| decyzje, zlecenia | `GET /api/decisions` (`state`), `POST /api/decisions/refresh`, `POST /api/decisions/{id}/show-in-session`, `GET /api/work-orders` |
| agenci | `POST /api/agents`, `GET /api/agents/{session}/{number}`, `POST …/message`, `POST …/stop` |
| autonomia | `GET /api/autonomy`, `PUT /api/autonomy/{category}` (poziom 3 odrzucany do czasu potwierdzenia biometrycznego) |
| audyt, stan | `GET /api/audit` (`limit`, `before`, `action`), `POST /api/audit/{id}/undo`, `GET /api/status` |
| zdarzenia | `GET /api/events` (SSE; `Last-Event-ID`/`last_event_id`; `mode=readout` kończy po zaległych), `WS /ws` |

### Kolejka: dzierżawa zadań i retencja

- `claim` ustawia `running`, `locked_by`, `locked_at` i zwiększa `attempts`. `complete` i `fail` działają tylko na zadaniu nadal
  dzierżawionym przez tego samego workera w tej samej próbie (`state='running' AND locked_by=… AND attempts=…`); spóźnione wywołanie
  workera, któremu zadanie odebrał `reclaim_stale`, kończy się ostrzeżeniem „utrata dzierżawy” (`fail` zwraca `lost`) i niczego nie zmienia.
- W trakcie obsługi worker co 60 s odświeża `locked_at` (`JobQueue.heartbeat`), więc długie zadanie nie jest odbierane po 600 s
  (`reclaim_stale`). Zadanie, które wyczerpało próby, trafia do `deferred` z `finished_at`.
- Retencja `jobs_finished` liczy od `coalesce(finished_at, run_at, created_at)`; `outbox` w stanach `sent/expired/cancelled` jest usuwany po 7 dniach,
  puste rozmowy po okresie retencji rozmów. `model_usage` (historia kosztów, bez treści) nie podlega retencji.
- Produkcyjnie działa jeden proces workera (`danaco_too_worker`). `python -m danaco_too.worker` rejestruje tylko obsługi domyślne
  (`retention.run`, `memory.review`) i służy do diagnostyki; uruchomiony równolegle ścigałby się o te same rodzaje zadań.

Błędy: `{"code": "E_…", "message": "…", "status": "error"}` z kodem HTTP z kontraktu. Komunikaty nie zawierają treści wiadomości.

## Zdarzenia (koperta z kontraktu, `seq` nadaje rdzeń)

Na żywo i do wznowienia: `chat.chunk`, `chat.end`, `error`, `notify.created`, `decisions.pending`, `queue.changed`, `agents.state`,
`device.registered`. Prywatne (bez `seq`): `auth.challenge`, `stream.ready`, `system.heartbeat`, `system.snapshot`. Wznowienie:
`lastEventId` w `auth.response` (WS) albo `Last-Event-ID` (SSE); brak ciągłości, następnie `E_RESUME_GAP` + `system.snapshot`. Nadmiar w kolejce
subskrybenta (256) zamyka gniazdo kodem 4408 — klient wznawia od `lastEventId`.

## Dziennik audytowy

Tabela `audit_log` tylko do dopisywania (wyzwalacze), łańcuch skrótów liczony w bazie, kontrola `audit_log_verify()`. Wpis: aktor
(`device:<id>`, `admin:<name>`, `system`), płaszczyzna, działanie `area.action`, poziom (read/change/critical), skrót i zredagowane
parametry (`redact.py`: bez treści i sekretów), skutek (`ok`, `denied:E_…`, `error:E_…`), token cofnięcia. Każda trasa zostawia wpis.

## Testy

```bash
tools/ladder.sh fast                       # składnia, lint, testy jednostkowe (unittest/pytest), świeżość kontraktu
tests/run-integration.sh core              # tymczasowy klaster PostgreSQL 18 + pgvector (nexus), JUnit w artifacts/test-runs/core/
tools/ladder.sh full                       # wszystko razem
```

## Odstępstwa od ADR i otwarte pozycje

- Sterownik bazy: `asyncpg` zamiast `psycopg 3` z decyzji „Rdzeń: język i stos”. Walidacja żądań: `pydantic` v2 (decyzja „Kontrakt: jedno źródło”); pakiet kontraktu pozostaje stdlib.
- Wyszukiwanie semantyczne działa z osadzeniami lokalnymi przez interfejs `Embedder`; prawdziwy model (bge-m3) i brama modelu
  (proces Code CLI przez bramę API `danaco-api-gateway`) są sprawdzane testami z atrapami.
- Dziennik audytowy nie ma retencji (nienaruszalny); partycjonowanie i archiwizacja nie są zaimplementowane.

Model (brama), głos, pamięć i osadzenia, agenci w tle, przegląd pamięci: [docs/runbooks/core-model-voice-memory-agents.md](../../docs/runbooks/core-model-voice-memory-agents.md).

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
