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
- Budowa witryny i klienta webowego `deploy/build-web`.
- Migracje bazy etapu przy `preview` i `promote` elementu server (`deploy/activate-server`).
- Pliki repozytorium: `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `.editorconfig`, `.gitattributes`.

### Zmienione
- Instalatory klientów publikuje `tools/release/publish.sh` do katalogu `artifacts/` projektu (adres bez zmian:
  https://too.danaco-group.pl/releases/).

### Usunięte
- `apps/web/tools/publish.sh` (kopia `dist/` wprost do katalogu witryny); zastępuje go element `web` programu
  `danaco-release`.

## Klienci 0.1.4 — 2026-10-14
- Wersja 0.1.4 (kod wersji 5) we wszystkich składnikach.

## Klienci 0.1.3 — 2026-10-14
- Strony pobierania i instalacji, paczka klienta web w wydaniach.

## Klienci 0.1.2 — 2026-10-14
- Aplikacja Windows (Tauri 2), wydanie testowe.

## Klienci 0.1.1 — 2026-10-14
- Rozszerzenie przeglądarki (Chromium i Firefox), teksty Dostępów w Androidzie; wydanie testowe.
