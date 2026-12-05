<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# Historia zmian

Format według Keep a Changelog; wersje według Semantic Versioning. Wydania serwera i witryny są identyfikowane
nazwą wydania (`<RRRRMMDD-GGMMSS>-<commit>`, `danaco-release status`), klienci numerem wersji.

## Niewydane

### Dodane
- Przepis wydań `deploy/release.conf` dla programu `danaco-release`: elementy `server` i `web`, staging
  (https://test-too.danaco-group.pl) i produkcja (https://too.danaco-group.pl), promocja bez przebudowy,
  natychmiastowe cofnięcie (`deploy/README.md`).
- Budowa witryny i klienta webowego `deploy/steps/build-web`.
- Migracje bazy etapu przy `preview` i `promote` elementu server (`deploy/steps/activate-server`).
- Pliki repozytorium: `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `.editorconfig`, `.gitattributes`.
- Kontrola PR i kolejki scalania `.github/workflows/pr-checks.yml`: analiza statyczna, testy, zależności, gitleaks,
  budowa elementów; szablony PR i zgłoszeń; hak `pre-push`; wzór zmiennych `.env.example`.

### Zmienione
- Instalatory klientów publikuje `tools/release/publish.sh` do katalogu `data/production/web/downloads` projektu
  (adres bez zmian: https://too.danaco-group.pl/releases/).
- Skrypty budowy i aktywacji leżą w `deploy/steps/`; `activate-server` czyta dane etapu z `data/<etap>/server`.
- Hak `pre-commit` wykonuje analizę statyczną zmienionych plików i gitleaks na zindeksowanych zmianach.
- `Cargo.lock`: aktualizacje `cookie`, `rustls-webpki`, `url` i `webpki-roots` usuwają zgłoszenia cargo-audit;
  wyjątek dla `RUSTSEC-2026-0620` w `.cargo/audit.toml`.
- Nazwy techniczne w całym repozytorium są angielskie (pliki, katalogi, identyfikatory, klucze konfiguracji, zmienne
  środowiska, flagi, trasy, pola JSON, typy komunikatów, kody błędów, klasy i atrybuty `data-`, tokeny `--too-*`),
  bez aliasów starych nazw; komentarze, dokumentacja i teksty interfejsu pozostają po polsku. Zmienione nazwy
  zewnętrzne: zmienne `DANACO_TOO_*` (m.in. `GATE_FILE`, `ARTIFACTS`, `RELEASES_DIRECTORY`, `RELEASES_ADDRESS`,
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
