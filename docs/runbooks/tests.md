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

Poziom `full` wykonuje pełny zestaw w jednym przebiegu: testy jednostkowe, integracyjne z mockami, testy rdzenia na tymczasowym klastrze PostgreSQL
(brak `initdb` to błąd, nie pominięcie), `vitest` i `cargo test` klienta Windows. Pominięty zostaje tylko `gradle test` bez Android SDK.

## Testy integracyjne (`tests/integration`)

| Katalog | Zawartość |
|---|---|
| `core/` | testy rdzenia na tymczasowym klastrze PostgreSQL 18 + pgvector; uruchomienie: `tests/run-integration.sh core` (w drabinie `full` bez ręcznych ustawień). Strumienie SSE czyta `Environment.live_client`: prawdziwy serwer uvicorn w pętli aplikacji, bo `TestClient` Starlette zwraca odpowiedź dopiero po jej zakończeniu |
| `contract/` | zgodność koperty i tras rdzenia z `contracts/schemas/contract.json` (bez bazy) |
| `mocks/` | mocki usług zewnętrznych używane przez testy rdzenia i bezpieczeństwa |

## Testy end-to-end (`tests/e2e`)

Rdzeń z emulatorem Androida, rdzeń z maszyną `windows` oraz rozszerzenie w Playwright.

| Plik | Zawartość |
|---|---|
| `scenarios/test_acceptance_scenarios.py` | scenariusze odbioru: część rdzeniowa działa zawsze (rejestracja, strumień odpowiedzi, agent w tle, wstrzyknięcia w treści, drugie urządzenie, odwołanie urządzenia, odporność na SMS i kolejka offline); klasa `TestAndroidScenarios` wykonuje na emulatorze rejestrację, rozmowę tekstową, odwołanie urządzenia i kolejkę offline w trybie samolotowym; klasa `TestWindowsScenarios` wykonuje na maszynie `windows` program przy kursorze (S09) oraz autostart, zasobnik i przybornik (S10); pozostałe części urządzeniowe są pomijane z powodem |
| `platforms.py` | platformy Android, Windows i rozszerzenie; `require()` pomija test z opisem tego, co go włączy; przy jawnie włączonej platformie (`DANACO_TOO_E2E_<P>=1`) bez zarejestrowanego adaptera test kończy się porażką; `not_automated()` pomija scenariusz bez automatyzacji z powodem także przy zarejestrowanym adapterze |
| `android_adapter.py` | adapter Androida: sesja strefy `android` przez `danaco-vm`, instalacja APK debug, sterowanie aplikacją przez drzewo UIAutomator (znaczniki `testTag` jako `resource-id`) |
| `windows_adapter.py` | adapter Windows: sesja strefy `windows` przez `danaco-vm`, wariant testowy instalatora, rdzeń zastępczy w maszynie, sterowanie interfejsem przez port debugowania WebView2 i pulpitem przez UI Automation oraz wejście VNC |
| `extension_adapter.py` | adapter rozszerzenia: uruchamia scenariusz Playwright `apps/extension/tests/e2e/acceptance.spec.mjs` (znacznik `@acceptance`, Chromium z kompilacją testową i mockiem rdzenia) i zwraca pomiary zapisane w pliku JSON wskazanym zmienną `DANACO_TOO_E2E_RESULT` |
| `windows/build-installer.sh` | wariant testowy instalatora NSIS: CSP i zakres pluginu HTTP dopuszczają rdzeń zastępczy na `127.0.0.1` maszyny |
| `windows/driver.mjs`, `windows/package.json` | sterownik interfejsu w maszynie (`playwright-core`, `connectOverCDP`): parowanie z opcjami pierwszego uruchomienia, rozmowa, strony WebView2, program przy kursorze z pomiarem czasu |
| `windows/desktop.ps1` | działania na pulpicie maszyny: zatwierdzanie okna potwierdzenia klucza, okno z tekstem do zaznaczenia, wykaz okien procesu (widoczne przez UI Automation, ukryte przez EnumWindows) |
| `conftest.py` | ścieżki do programu integracyjnego rdzenia (klaster próbny, klient podpisujący), rejestracja adapterów Androida i Windows przy `DANACO_TOO_E2E_ANDROID=1` i `DANACO_TOO_E2E_WINDOWS=1` oraz zamknięcie sesji maszyn po przebiegu |

Uruchomienie na serwerze: `tools/test-cluster.sh python -m pytest -q tests/e2e`. Część urządzeniową włączają zmienne `DANACO_TOO_E2E_ANDROID=1`, `DANACO_TOO_E2E_WINDOWS=1`, `DANACO_TOO_E2E_EXTENSION=1` oraz rejestracja adaptera przez klienta. Kryteria zaliczenia scenariuszy są w docstringach testów.

Scenariusze Androida wymagają APK debug (`gradle assembleDebug` w `apps/android`; inny plik wskazuje `DANACO_TOO_E2E_ANDROID_APK`). Rdzeń testowy nasłuchuje na `127.0.0.1:13200` (`DANACO_TOO_E2E_DEVICE_PORT`), a strefa `android` przekazuje ten port do emulatora jako `http://10.0.2.2:13200` (`host_ports` w `/danaco-nexus/danaco-services/vm-broker/config/vm-pools.json`); aplikacja debug dopuszcza HTTP do tego adresu. Adapter uruchamia własną sesję emulatora i zamyka ją po przebiegu; przy poprawianiu testów `DANACO_TOO_E2E_ANDROID_JOB=<zadanie>` wskazuje sesję uruchomioną wcześniej poleceniem `danaco-vm --zadanie <zadanie> android start`, której adapter nie zamyka. SMS przychodzący, połączenie i odcisk palca (S05, S06, S07, S14) wymagają konsoli emulatora, której strefa nie udostępnia, a S03, S04 i S08 wymagają telefonu fizycznego; te scenariusze są pomijane z powodem.

Scenariusze Windows wymagają wariantu testowego instalatora: adapter buduje go poleceniem `tests/e2e/windows/build-installer.sh <katalog>` albo bierze gotowy plik z `DANACO_TOO_E2E_WINDOWS_INSTALLER`. Maszyna `windows` nie widzi serwera, więc adapter uruchamia w niej rdzeń zastępczy (`apps/web/tests/e2e/mock-server.mjs` na `127.0.0.1:4599` z `tests/integration/mocks/mock_core.py` na `127.0.0.1:18491`) i zapisuje `coreUrl` w `%APPDATA%\pl.danaco.too.windows\settings.json`. Port debugowania WebView2 (`9222`) włącza polityka `HKLM\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments` dla `danaco-too-windows.exe`, bo Tauri pomija zmienną `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`. Maszyna nie ma Windows Hello, więc okno „Danaco Too — potwierdzenie” zatwierdza `desktop.ps1 confirm`. Zaznaczenie tekstu i skrót Ctrl+Spacja idą wejściem VNC maszyny, bo Windows nie oddaje fokusu procesowi uruchomionemu w tle. S10 zamiast wylogowania wykonuje polecenie z wpisu `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` w sesji pulpitu. Część komputera w S12 jest pomijana z powodem: maszyna nie widzi rdzenia testowego serwera, a emulator nie widzi maszyny. `DANACO_TOO_E2E_WINDOWS_JOB=<zadanie>` wskazuje sesję uruchomioną wcześniej, której adapter nie zamyka.

Pominięcie testu nie jest zaliczeniem bramki wydania:

- `tools/ladder.sh full` buduje `apps/extension/dist` przed testami rozszerzenia (`pnpm install --frozen-lockfile` w `apps/extension`, gdy brak `node_modules`, potem `node scripts/build.mjs`); brak `pnpm` albo błąd budowy kończy drabinę;
- `tools/ladder.sh full` wykonuje `gradle test` (`packages/kotlin`) z Android SDK z `DANACO_TOO_ANDROID_SDK` (domyślnie `/danaco-nexus/danaco-programs/code/android/sdk`); brak `gradle` albo katalogu SDK z `platforms/` kończy drabinę błędem z instrukcją;

- gdy `DANACO_TOO_E2E_<PLATFORM>=1`, a adapter platformy nie jest zarejestrowany, `require()` zgłasza `AssertionError`; pominięcie zostaje tylko wtedy, gdy platforma nie jest włączona zmienną;
- `tools/ladder.sh release` z `DANACO_TOO_LADDER_EXTENSION=1` uruchamia zestaw rozszerzenia (`pnpm --dir apps/extension run build:e2e` i `run e2e --grep-invert @acceptance --reporter=list,junit`) i liczy elementy `skipped` w raporcie junit; wartość większa od 0 oraz brak pliku junit są błędem kroku; następnie uruchamia scenariusz odbioru podsumowań przez adapter rozszerzenia (`DANACO_TOO_E2E_EXTENSION=1`, `pytest tests/e2e -k test_device_search_overlay_and_mail`);
- `DANACO_TOO_LADDER_ANDROID=1` i `DANACO_TOO_LADDER_WINDOWS=1` uruchamiają `tests/e2e` z odpowiednią zmienną `DANACO_TOO_E2E_<P>=1`; obie platformy mają zarejestrowane adaptery, a scenariusze bez automatyzacji są pomijane z powodem.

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

## Audyt dostępności klienta web (`apps/web/tests/e2e/a11y.cjs`)

Audyt otwiera w Chromium (Playwright) dziewięć ekranów klienta na serwerze zastępczym rdzenia `apps/web/tests/e2e/mock-server.mjs` i uruchamia na każdym axe-core z tagami `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` i `wcag22aa`. Widoki: ekrany conversation, context, messages, memory, decisions, history, apps, settings i more w oknie szerokim (1360×820) i wąskim (390×844), w motywie jasnym i ciemnym (40 widoków).

Uruchomienie ręczne (po zbudowaniu `apps/web/dist`, w powłoce z wczytanym `tools/config.sh`, który ustawia `NODE_PATH`; skrypt sam uruchamia serwer zastępczy):

```
node apps/web/tests/e2e/a11y.cjs 4598 <katalog-wyników>
```

Plik axe-core jest szukany w katalogach z `NODE_PATH`; `DANACO_TOO_AXE_CORE` wskazuje plik `axe.min.js` wprost. Kod wyjścia 1 oznacza co najmniej jedno naruszenie WCAG; uwagi dobrych praktyk (np. `heading-order`) są wypisywane jako `INFO` i nie przerywają audytu. Wynik zapisuje `a11y.json` w katalogu wyników. `tools/ladder.sh release` uruchamia audyt w kroku 12.

## Regresja wizualna klienta web (`apps/web/tests/e2e/visual.cjs`)

Skrypt robi zrzuty ekranu parowania i dziewięciu ekranów klienta w dwóch układach (`wide-light`: 1360×820, motyw jasny; `narrow-dark`: 390×844, motyw ciemny), razem 20 obrazów, i porównuje je ze wzorcami z `apps/web/tests/e2e/baseline/<ekran>-<układ>.png`. Porównanie odbywa się piksel po pikselu w przeglądarce (bez dodatkowych zależności): widok jest błędny, gdy więcej niż 0,3 % pikseli różni się o ponad 24 poziomy kanału albo zmienił się rozmiar obrazu. Animacje i przejścia są wyłączone, elementy `time` i `[data-volatile]` ukryte, strefa czasu to Europe/Warsaw.

Motyw wybiera klucz `too-theme` w localStorage (`light`, `dark`, `system`; domyślnie `dark`), a nie preferencja systemu; skrypty ustawiają go przed wczytaniem strony.

```
node apps/web/tests/e2e/visual.cjs 4597 <katalog-wyników>            # porównanie; różnice jako diff-<widok>.png
node apps/web/tests/e2e/visual.cjs 4597 <katalog-wyników> --update   # zapis nowych wzorców
```

Wzorce wolno aktualizować dopiero po zatwierdzonej zmianie wyglądu. `tools/ladder.sh release` uruchamia porównanie w kroku 12.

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
