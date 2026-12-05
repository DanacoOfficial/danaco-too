<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/runbooks/running-core-locally.md -->
<!-- Responsibility:   Documents running-core-locally.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Uruchomienie rdzenia lokalnie

Rdzeń udostępnia API `/api/...`, kanał `WS /ws` i zapas SSE na `127.0.0.1:18481`. Szczegóły tras, konfiguracji i
uwierzytelnienia: [services/core/README.md](../../services/core/README.md). Podpisano: Danaco Official.

## Wymagania
- Python ≥ 3.13 (`requires-python` w `services/core/pyproject.toml`). Środowisko tworzy `tools/setup-venv.sh` (`uv`, Python 3.13)
  w katalogu repozytorium (`.venv`, ignorowane przez git).
- Zależności tylko w `.venv`: starlette, uvicorn, websockets (protokół WebSocket uvicorn), asyncpg, pydantic, cryptography, httpx (+ pytest, ruff, jsonschema do testów).
- PostgreSQL 18 z pgvector 0.8.1 (rozszerzenie `vector` i `pg_trgm`). Do prób: klaster tymczasowy
  `tools/test-cluster.sh <command>` (programy z `pg_config --bindir`, pgvector z
  `/danaco-nexus/danaco-services/postgresql/extensions/pgvector`; dane połączenia w zmiennych `DANACO_TOO_TEST_PG_*`).

## Kroki

```bash
tools/setup-venv.sh                                     # .venv + pip install -e services/core[dev]
export PYTHONPATH=packages/python:services/core/src
export DANACO_TOO_PG_HOST=<katalog gniazda> DANACO_TOO_PG_PORT=<port> DANACO_TOO_PG_USER=<rola> DANACO_TOO_PG_DATABASE=too
.venv/bin/python -m danaco_too.migrate up               # schemat bazy
.venv/bin/python -m danaco_too.admin pair               # kod rejestracji pierwszego urządzenia
.venv/bin/python -m danaco_too                          # API na 127.0.0.1:18481
curl -s http://127.0.0.1:18481/api/health              # {"status":"ok","version":"0.2.0","sha":"…"}
```

Bez `PG_HOST`/`PG_DSN` rdzeń odpowiada tylko na `/api/health`, a pozostałe trasy zwracają `E_DATABASE_UNAVAILABLE` (503).
Model: `DANACO_TOO_MODEL_MODE=cli` (proces miejsca `danaco-too/voice`) albo, do prób, `DANACO_TOO_MODEL_COMMAND='["python","tests/integration/mocks/mock_model.py","--name","welcome"]'`.

## Testy

```bash
tools/ladder.sh fast          # składnia, lint, testy jednostkowe, świeżość kontraktu i tokenów
tests/run-integration.sh core # integracyjne z tymczasowym klastrem PostgreSQL (nexus)
tools/ladder.sh full          # fast + mocki + integracyjne rdzenia
```

Mocki ręcznie: `python tests/integration/mocks/mock_core.py --port 18491`, `python tests/integration/mocks/mock_model.py --name welcome`.

Przed próbą sprawdź, czy port jest wolny (`ss -ltn 'sport = :18481'`) i po próbie zakończ proces.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
