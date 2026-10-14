# Uruchomienie rdzenia lokalnie

Szkielet rdzenia (faza C0) udostępnia `GET /api/zdrowie` na `127.0.0.1:18481`. Podpisano: Danaco Official.

## Wymagania

- Python ≥ 3.13 (`requires-python` w `services/core/pyproject.toml`; sprawdzone na 3.13 i 3.14).
- Instalacja zależności (Starlette, uvicorn, pytest, httpx) **wyłącznie w środowisku wirtualnym** `.venv` (ignorowane przez git). Na danaco-server nie ma `pip` ani `ensurepip` — instalację i testy rdzenia wykonuje się na nexusie (klon repozytorium w `$TMPDIR`).

## Kroki

```bash
tools/setup-venv.sh                       # .venv + pip install -e services/core[dev]
PYTHONPATH=packages/python .venv/bin/python -m danaco_too_core
curl -s http://127.0.0.1:18481/api/zdrowie
# {"status":"ok","version":"0.1.0","sha":"<skrót commita>"}
```

Konfiguracja (kolejność: domyślne ← plik JSON ← zmienne środowiska):

| Zmienna | Znaczenie | Domyślnie |
|---|---|---|
| `DANACO_TOO_CONFIG` | ścieżka pliku JSON z kluczami `host`, `port`, `log_level` | brak |
| `DANACO_TOO_HOST` | adres nasłuchu | `127.0.0.1` |
| `DANACO_TOO_PORT` | port | `18481` |
| `DANACO_TOO_LOG_LEVEL` | poziom dziennika | `INFO` |
| `DANACO_TOO_SHA` | skrót wydania (zamiast `git rev-parse`) | z gita |

Dziennik: jeden obiekt JSON na wiersz, bez treści wiadomości (pola `text`, `payload`, `content` itp. są odrzucane).

## Testy

```bash
tools/ladder.sh fast      # składnia, lint, testy jednostkowe, świeżość kontraktu i tokenów
tools/ladder.sh full      # + testy integracyjne (atrapy mock-core i mock-model)
```

Atrapy ręcznie: `python tests/integration/mocks/mock_core.py --port 18491`, `python tests/integration/mocks/mock_model.py --name powitanie`.

Przed próbą sprawdź, czy port jest wolny (`ss -ltn 'sport = :18481'`) i po próbie zakończ proces.
