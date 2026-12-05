<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/runbooks/tests.md -->
<!-- Responsibility:   Documents tests.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Testy przekrojowe

Testy jednostkowe leżą w `tests/` każdego składnika (`apps/*/tests`, `services/*/tests`). Katalog `tests/` zawiera testy przekrojowe: `integration/`, `e2e/`, `security/` i `performance/`. Poziomy uruchamia `tools/ladder.sh fast|full|release`.

## Środowisko testów Pythona

`tools/ladder.sh` sam przygotowuje środowisko testów poleceniem `tools/test-environment.sh`: tworzy `build/test-venv` (katalog poza gitem; zmienna `DANACO_TOO_TEST_VENV`)
z zależności zadeklarowanych w `services/core/pyproject.toml` (grupa `dev`: pytest, pytest-timeout, httpx, ruff, jsonschema) i `services/worker/pyproject.toml`.
Odcisk deklaracji zapisany w środowisku decyduje, czy zostanie odtworzone; środowisko produkcyjne (`venv-too`) nie jest używane. Zmienna `PYTHON` wskazuje
inny interpreter (wybór operatora). Ścieżki pakietów ustawia `pyproject.toml` (`pythonpath`) i drabina, więc ręczny `PYTHONPATH` nie jest potrzebny.
Każdy test ma limit czasu `timeout = 60` s (pytest-timeout, metoda `signal`).

Poziom `full` wykonuje pełny zestaw w jednym przebiegu: testy jednostkowe, integracyjne z atrapami, testy rdzenia na tymczasowym klastrze PostgreSQL
(brak `initdb` to błąd, nie pominięcie), `vitest` i `cargo test` klienta Windows. Pominięty zostaje tylko `gradle test` bez Android SDK.

## Testy integracyjne (`tests/integration`)

| Katalog | Zawartość |
|---|---|
| `core/` | testy rdzenia na tymczasowym klastrze PostgreSQL 18 + pgvector; uruchomienie: `tests/run-integration.sh core` (w drabinie `full` bez ręcznych ustawień). Strumienie SSE czyta `Environment.live_client`: prawdziwy serwer uvicorn w pętli aplikacji, bo `TestClient` Starlette zwraca odpowiedź dopiero po jej zakończeniu |
| `contract/` | zgodność koperty i tras rdzenia z `contracts/schemas/contract.json` (bez bazy) |
| `mocks/` | atrapy usług zewnętrznych używane przez testy rdzenia i bezpieczeństwa |

## Testy end-to-end (`tests/e2e`)

Rdzeń z emulatorem Androida, rdzeń z maszyną `windows` oraz rozszerzenie w Playwright.

| Plik | Zawartość |
|---|---|
| `scenarios/test_acceptance_scenarios.py` | scenariusze odbioru: część rdzeniowa działa zawsze (rejestracja, strumień odpowiedzi, agent w tle, wstrzyknięcia w treści, drugie urządzenie, odwołanie urządzenia, odporność na SMS i kolejka offline), części urządzeniowe są szkieletami z atrapą platformy |
| `platforms.py` | atrapy platform Android, Windows i rozszerzenie; `require()` pomija test z opisem tego, co go włączy; przy jawnie włączonej platformie (`DANACO_TOO_E2E_<P>=1`) bez zarejestrowanego adaptera test kończy się porażką |
| `conftest.py` | ścieżki do pomocnika integracyjnego rdzenia (klaster próbny, klient podpisujący) |

Uruchomienie na serwerze: `tools/test-cluster.sh python -m pytest -q tests/e2e`. Część urządzeniową włączają zmienne `DANACO_TOO_E2E_ANDROID=1`, `DANACO_TOO_E2E_WINDOWS=1`, `DANACO_TOO_E2E_EXTENSION=1` oraz rejestracja adaptera przez klienta. Kryteria zaliczenia scenariuszy są w docstringach testów.

Pominięcie testu nie jest zaliczeniem bramki wydania:

- `tools/ladder.sh full` buduje `apps/extension/dist` przed testami rozszerzenia (`pnpm install --frozen-lockfile` w `apps/extension`, gdy brak `node_modules`, potem `node scripts/build.mjs`); brak `pnpm` albo błąd budowy kończy drabinę;
- `tools/ladder.sh full` wykonuje `gradle test` (`packages/kotlin`) z Android SDK z `DANACO_TOO_ANDROID_SDK` (domyślnie `/danaco-nexus/danaco-programs/code/android/sdk`); brak `gradle` albo katalogu SDK z `platforms/` kończy drabinę błędem z instrukcją;

- gdy `DANACO_TOO_E2E_<PLATFORM>=1`, a adapter platformy nie jest zarejestrowany, `require()` zgłasza `AssertionError`; pominięcie zostaje tylko wtedy, gdy platforma nie jest włączona zmienną;
- `tools/ladder.sh release` z `DANACO_TOO_LADDER_EXTENSION=1` uruchamia zestaw rozszerzenia (`pnpm --dir apps/extension run build:e2e` i `run e2e --reporter=list,junit`) i liczy elementy `skipped` w raporcie junit; wartość większa od 0 oraz brak pliku junit są błędem kroku;
- `DANACO_TOO_LADDER_ANDROID=1` i `DANACO_TOO_LADDER_WINDOWS=1` uruchamiają `tests/e2e` z odpowiednią zmienną `DANACO_TOO_E2E_<P>=1`; do czasu rejestracji adaptera kończy się to porażką, bo bramka nie może zostać zaliczona bez klienta.

## Testy bezpieczeństwa (`tests/security`)

Testy SEC01–SEC13 i uzupełniające. Rdzeniowe działają na tymczasowym klastrze: `tools/test-cluster.sh python -m pytest -q tests/security`.

| Plik | Zakres |
|---|---|
| `test_sec_external_content.py`, `injection_corpus.json` | SEC01 (5 kanałów × 6 poleceń), SEC02 (zasady niezależne od modelu), SEC10 (kategorie wyłączone), eskalacja autonomii |
| `test_sec_devices.py` | SEC03 (odwołanie, WebSocket ≤ 5 s), SEC05 (działania krytyczne), SEC06 (kod rejestracji, limit prób), SEC07 (integralność, powtórzenia), podszycie urządzenia, odwołany klucz, limit szybkości, fuzzing wejść |
| `test_sec_audit_logs.py` | SEC08 (łańcuch skrótów), audyt bez treści, redakcja sekretów, wyciek w dzienniku technicznym |
| `test_sec_artifacts.py` | SEC04 (klucze i adresy wewnętrzne), SEC12 (sudo, klucze SSH) w źródłach i rozpakowanych artefaktach (`DANACO_TOO_ARTIFACTS`) |
| `test_sec_manifests.py` | uprawnienia Androida, CSP i uprawnienia rozszerzenia (manifesty Chromium i Firefox budowane przez `node`; przy `DANACO_TOO_LADDER_RELEASE=1` brak `node` jest błędem), CSP i uprawnienia Tauri, regresja `tools/secret-scan.sh` |
| `scans.sh` | SEC11: osv-scanner, trivy fs, semgrep, gitleaks (bramka: 0 krytycznych bez wyjątku w `sec11-exceptions.txt`; brak wyniku lub błąd odczytu raportu to błąd skanu; `DANACO_TOO_SCANS_REQUIRED=1` czyni błędem także brak narzędzia) |
| `api_staging.sh` | SEC13 i TLS: testssl.sh, nagłówki, ZAP; wymaga adresu staging |

SEC09 (klucz w sprzęcie) wymaga klienta na urządzeniu; kryterium jest w `tests/e2e` (część urządzeniowa scenariusza rejestracji). Znane błędy rdzenia są oznaczone dekoratorem z `known_issues.py`: test opisuje bezpieczne zachowanie i jest oczekiwaną porażką, a po poprawce kodu unittest zgłasza „unexpected success” i znacznik należy usunąć.

## Testy wydajności (`tests/performance`)

Pomiary wydajności i rozmiaru: 15 metryk z celami w `targets.json`.

| Plik | Metryki | Uruchomienie |
|---|---|---|
| `core_benchmark.py` | kolejka offline (część rdzenia), pamięć rdzenia (obciążenie 20 klientów WebSocket), TTFB API (połączenie WebSocket, narzut strumienia modelu) | `tools/test-cluster.sh python tests/performance/core_benchmark.py` (zależności: `requirements.txt`) |
| `size_budgets.sh` | rozmiar APK, rozmiar NSIS, rozmiar ZIP rozszerzenia | `tests/performance/size_budgets.sh [directory]` |
| procedury poniżej | pozostałe metryki (od czasu do pierwszego dźwięku do jakości rozpoznawania słowa aktywującego) | pomiar na emulatorze, telefonie i maszynie `windows` z zainstalowanym klientem |

Pomiar rdzenia idzie na prawdziwym procesie uvicorn bez Caddy (127.0.0.1), więc wyznacza dolne ograniczenie opóźnień; pomiar za Caddy wymaga osobnego uruchomienia na serwerze. Źródłem zdarzeń obciążenia jest `POST /api/queue` (każde wywołanie to `queue.changed` do wszystkich klientów WebSocket). Wynik: `core-performance.json` i tabela „zmierzone vs cel”; kod wyjścia różny od 0 przy niespełnionym celu (`--only-report` wyłącza).

### Czas do pierwszego dźwięku odpowiedzi głosowej

Cel: p50 ≤ 1,5 s, p95 ≤ 2,5 s przy Wi-Fi; LTE p50 ≤ 2,0 s. Budżet etapów: VAD 300 ms + STT 250 ms + model 600 ms + TTS 250 ms + sieć 100 ms.

1. Klient zapisuje znaczniki `voice.eos` (koniec wypowiedzi) i `voice.first_audio` (pierwszy dźwięk) w dzienniku zdarzeń aplikacji (bez treści).
2. Rdzeń zapisuje czasy etapów w audycie technicznym: `stt_ms`, `model_ttfb_ms`, `tts_first_chunk_ms` (bez treści).
3. 30 powtórzeń; czas = `voice.first_audio − voice.eos`; zestawienie p50 i p95 oraz podział na etapy.

### Jakość rozpoznawania słowa aktywującego

Cel: fałszywe wyzwolenia ≤ 1/dobę, odrzucenia ≤ 5 % w 50 próbach.

Pomiar na telefonie: 50 wypowiedzi słowa aktywującego w różnych odległościach (do 5 m) i 8 h ciszy z dźwiękami otoczenia; zapis zdarzeń wyzwolenia w dzienniku aplikacji (liczby, bez nagrań). Test jednostkowy detekcji z pliku audio jest zaliczką, nie dowodem odbioru (scenariusz słowa aktywującego: co najmniej 9 z 10, 0 fałszywych w godzinie ciszy).

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
