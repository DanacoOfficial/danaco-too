<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           CHANGELOG.md -->
<!-- Responsibility:   Documents CHANGELOG.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Historia zmian

Format według Keep a Changelog; wersje według Semantic Versioning. Wydania serwera i witryny są identyfikowane
nazwą wydania (`<RRRRMMDD-GGMMSS>-<commit>`, `danaco-release status`), klienci numerem wersji.

## Niewydane

### Naprawione
- Komentarze, docstringi i dokumenty spełniają `style_guard.py` bez naruszeń blokujących: pełne zdania z orzeczeniem, brak skrótów myślowych i strzałek, brak oznaczeń literowo-numerycznych scenariuszy i brak daty prac w polu `Version` nagłówków. Generator kontraktu oznacza pliki wygenerowane znacznikiem `@generated`. Zachowanie programu bez zmian.
- Sześć testów strumieni (`TestStreamCleanup`, `TestRevocationClosesStreams`) przechodzi: strumień SSE czytany jest z prawdziwego serwera uvicorn (`Environment.live_client`),
  bo `TestClient` Starlette nie zwraca odpowiedzi przed jej zakończeniem. Kod produktu bez zmian.
- `tools/ladder.sh` sam przygotowuje środowisko testów (`tools/test-environment.sh`, `build/test-venv`); poziom `full` wykonuje testy z bazą bez ręcznego `PYTHONPATH`,
  a brak `initdb` jest błędem. Limit czasu każdego testu: 60 s (pytest-timeout). Licznik testów Node w drabinie podaje liczbę zaliczonych.

### Naprawione
- Standard projektu 1.2.0 (`tools/standard`, test `tests/standard/test_migrations.py`): reguła `migrations.applied-changed` pilnuje, by zastosowana migracja nie zmieniła treści względem `origin/main` i ostatniego tagu; migracje, fixtures i pliki danych są domyślnie poza regułą nagłówków. Test sum `databases/migrations/checksums.tsv` zostaje.
- `tools/ladder.sh full` i `release` budują `apps/extension/dist` (`pnpm install --frozen-lockfile` i `node scripts/build.mjs`) przed testami jednostkowymi rozszerzenia, więc dwa testy paczki produkcyjnej nie są już pomijane.
  Budowa wykryła błąd w `apps/extension/src/panel.ts` (stała `attachment` przypisywana do samej siebie po przemianowaniu zmiennych: `Cannot assign to "attachment"`); naprawiony.
- `tools/ladder.sh full` i `release`: brak `gradle` albo Android SDK jest błędem z instrukcją, nie pominięciem. `DANACO_TOO_ANDROID_SDK` ma domyślną wartość `/danaco-nexus/danaco-programs/code/android/sdk` (`tools/config.sh`).
- `tools/check-freshness.sh` pomija katalogi `build/` (wynik `gradle test` w `packages/kotlin` zostawiał je obok wytworów generatora i `ladder.sh fast` w haku pre-push kończył się błędem po `ladder.sh full`).
- `tools/test-cluster.sh`: katalog gniazda klastra próbnego leży pod krótką ścieżką w `/tmp`, gdy katalog tymczasowy jest głęboki (limit 107 bajtów ścieżki gniazda Unix; `TMPDIR` konta serwera przekraczał go i klaster nie startował).
- Migracje `databases/migrations/*.sql` przywrócone bajt w bajt do treści z 80c82a4 (nagłówki producenta z 4d1c93f zmieniły sumy kontrolne zastosowanych migracji i zatrzymały wdrożenie).
  Katalog `databases/migrations/**` i `pnpm-lock.yaml` są w `header_exempt`; wykaz sum `databases/migrations/checksums.tsv` i test `test_migration_checksums.py`
  (drabina `fast`) pilnują niezmienności (`docs/runbooks/migrations.md`).

### Dodane
- Przepis wydań `deploy/release.conf` dla programu `danaco-release`: elementy `server` i `web`, staging
  (https://test-too.danaco-group.pl) i produkcja (https://too.danaco-group.pl), promocja bez przebudowy,
  natychmiastowe cofnięcie (`deploy/README.md`).
- Budowa witryny i klienta webowego `deploy/steps/build-web`.
- Migracje bazy etapu przy `preview` i `promote` elementu server (`deploy/steps/activate-server`).
- Pliki repozytorium: `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `.editorconfig`, `.gitattributes`.
- Kontrola PR i kolejki scalania `.github/workflows/pr-checks.yml`: analiza statyczna, testy, zależności, gitleaks,
  budowa elementów; szablony PR i zgłoszeń; hak `pre-push`; wzór zmiennych `.env.example`.

### Dodane (konfiguracja środowiska)
- Jedyny moduł czytający środowisko w każdym składniku: `services/core/src/danaco_too/config.py` (jawna lista `OPTIONS` z 110 opcjami, walidacja przy starcie,
  opcje wymagane przez worker), `tools/config.sh` i `tools/config.py` (skrypty i narzędzia), `deploy/steps/config.sh` (kroki wydania),
  `apps/extension/tests/e2e/environment.mjs` (testy E2E rozszerzenia). Stałe limity kontraktu: `services/core/src/danaco_too/constants.py` oraz
  `config.ts`, `config.mjs` i `config.rs` klientów. Opis wszystkich zmiennych: `.env.example`; wyjątki od schematu: `.github/verify-exceptions.tsv`.
- Testy modułów konfiguracji: `services/core/tests/test_config.py`, `tests/tools/test_tools_config.py`, `apps/extension/tests/unit/config.test.ts`.

### Dodane (standard projektu)
- Kontrola standardu projektu (warstwa 1) `tools/standard` z konfiguracją `.github/project-standard.json` (profil `wieloskladnikowy`, tryb `report`)
  i wyjątkami `.github/standard-exceptions.tsv`; testy `tests/standard`; wywołania w hakach `pre-commit` (`--staged`) i `pre-push` (`--full`).
- Nagłówki producenta i stopki w plikach źródłowych, skryptach i dokumentach (`tools/standard/add-headers.py`).

### Usunięte
- Kontrola PR `.github/workflows/pr-checks.yml` i `.github/dependabot.yml` (decyzja Danaco Official: kontrole uruchamiają hooki lokalne,
  Dependabot jest wyłączony).

### Zmienione
- `CONTRIBUTING.md` opisuje bieżące ustawienia GitHub organizacji: Dependabot (alerty i aktualizacje zabezpieczeń), skanowanie sekretów
  z push protection i prywatne zgłaszanie podatności z konfiguracji bezpieczeństwa „Danaco — repozytoria publiczne”; GitHub Actions i CodeQL wyłączone.
- Zmienne środowiska narzędzi i testów mają schemat `DANACO_TOO_<NAZWA>` bez aliasów (`LADDER_*`, `SCANS_REQUIRED`, `SEMGREP_RULES`, `PG_BIN`, `PYTHON_BASE`,
  `PYTHON_VERSION`, `ADB`, `ANDROID_HOME`, `DANACO_HOOK_FULL`, `TOO_*_PORT`, `FIREFOX_BIN`); zmienne systemowe i `DANACO_PROJECT_DIR` są wyjątkami.
- Wartości domyślne ścieżek, adresów, kont, limitów i czasów rdzenia leżą w `config.py` (opcje) albo `constants.py` (stałe kontraktu); `integrations/settings.py`
  buduje ustawienia z `Config`. `tools/embedding-server.py` wymaga `--host` i `--port`.
- `tools/ladder.sh` wykonuje wszystkie kroki w prywatnym katalogu `TMPDIR` usuwanym przy zakończeniu (po przebiegu w katalogu tymczasowym nic nie zostaje).
- Konfiguracja `pytest.ini` i `ruff.toml` przeniesiona do `pyproject.toml` w korzeniu (korzeń repozytorium zawiera tylko wpisy ze wzorca profilu).
- Instalatory klientów publikuje `tools/release/publish.sh` do katalogu `data/production/web/downloads` projektu
  (adres bez zmian: https://too.danaco-group.pl/releases/).
- Skrypty budowy i aktywacji leżą w `deploy/steps/`; `activate-server` czyta dane etapu z `data/<etap>/server`.
- Hak `pre-commit` wykonuje analizę statyczną zmienionych plików i gitleaks na zindeksowanych zmianach.
- `Cargo.lock`: aktualizacje `cookie`, `rustls-webpki`, `url` i `webpki-roots` usuwają zgłoszenia cargo-audit;
  wyjątek dla `RUSTSEC-2026-0620` w `.cargo/audit.toml`.
- Nazwy techniczne w całym repozytorium są angielskie (pliki, katalogi, identyfikatory, klucze konfiguracji, zmienne
  środowiska, flagi, trasy, pola JSON, typy komunikatów, kody błędów, klasy i atrybuty `data-`, tokeny `--too-*`),
  bez aliasów starych nazw; komentarze, dokumentacja i teksty interfejsu pozostają po polsku. Zmienione nazwy
  zewnętrzne: zmienne `DANACO_TOO_*` (między innymi `GATE_FILE`, `ARTIFACTS`, `RELEASES_DIRECTORY`, `RELEASES_ADDRESS`,
  `UPDATE_KEY`, `UPDATE_PASSWORD`, `PUBLIC_KEY`, `SECRETS`, `RELEASE_RESULT`), parametr SSE `?mode=readout`, pola
  `latest.json` (`version`, `date`, `files`, `signingMethod`), flagi `publish.sh` (`--dry-run`, `--join`), trasa makiet
  `/mockups/`, plik stanu `model-accounts/rotation.json`. Pierwsze `publish.sh` po zmianie musi być pełne (bez `--join`).
- `design-tokens.json`: klucze skali odstępów `space-0` … `space-16` (wcześniej zdublowane).

### Usunięte
- `apps/web/tools/publish.sh` (kopia `dist/` wprost do katalogu witryny); zastępuje go element `web` programu
  `danaco-release`.
- `design/mockups/screenshots/` (zrzuty makiet i klienta; pochodne makiet HTML, odtwarzalne).

## Klienci 0.1.4 — 2026-10-14
- Wersja 0.1.4 (kod wersji 5) we wszystkich składnikach.

## Klienci 0.1.3 — 2026-10-14
- Strony pobierania i instalacji, paczka klienta web w wydaniach.

## Klienci 0.1.2 — 2026-10-14
- Aplikacja Windows (Tauri 2), wydanie testowe.

## Klienci 0.1.1 — 2026-10-14
- Rozszerzenie przeglądarki (Chromium i Firefox), teksty Dostępów w Androidzie; wydanie testowe.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
