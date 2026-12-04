<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# apps/web — klient webowy Danaco Too

SPA w TypeScript bez frameworka (komponenty `too-*`, bundler Vite) oraz witryna produktu. Wynik budowy: statyczny katalog `dist/` publikowany pod `https://too.danaco-group.pl/`:

| Adres | Zawartość | Źródło |
|---|---|---|
| `/` | witryna produktu (strona główna: start, funkcje, platformy, bezpieczeństwo, pytania, stopka) | `site/` (komponenty `site/components/<nazwa>/`, punkty montowania `site/pages/`, arkusze `site/styles/`, zasoby `site/assets/` → `/site/`), budowa `tools/build-site.mjs` |
| `/app/` | aplikacja web (base `/app/`, trasy po `#`) | `src/`, `index.html`, `vite build` → `dist/app/` |
| `/pobierz/`, `/polityka-prywatnosci/` | strony pobierania, instalacji, weryfikacji; polityka prywatności | `public/download/`, `site/pages/privacy-policy/` (katalogi źródłowe mają nazwy angielskie; budowa zapisuje je pod polskimi adresami według tabeli `ADRESY` w `tools/build-site.mjs`) |
| `/fonts/`, `/logo/`, `/too-icons.svg`, `/icon.svg` | pliki publiczne wspólne dla witryny i aplikacji | `public/` (kopiowane przez budowę witryny; `publicDir: false` w Vite) |

Stare adresy aplikacji `/#<ekran>` przekierowuje komponent `app-redirect` do `/app/#<ekran>`. Konfiguracja Caddy: `danaco-config`, `danaco-server-config/services/caddy/nexus/sites/danaco-too.caddy` (blok `handle /app/*` z zapasowym `/app/index.html`).

## Pierwsze urządzenie

Ekran parowania ma dwa tryby: **Pierwsze urządzenie** (domyślny dla przeglądarki bez tożsamości; adres `/app/#pierwsze-urzadzenie`) — kod rejestracji wydany na serwerze poleceniem `tools/registration-code.sh` z katalogu głównego repozytorium (uruchamia `python -m danaco_too.admin pair` w środowisku jednostki `danaco-too.service`), oraz **Kolejne urządzenie** (domyślny po odłączeniu; adres `/app/#kolejne-urzadzenie`) — kod parowania z Ustawień sparowanego urządzenia. Rdzeń przyjmuje oba kody tą samą trasą `POST /api/urzadzenia/rejestracja`; przeglądarka dostaje poziom `browser`.

## Wygląd

System projektowy Too (gałąź `design-too`, dawniej `design-nexus`): tokeny `--too-*` z `packages/typescript/design-tokens/dist/too.css` (źródło: `contracts/design-tokens.json`), zestaw komponentów `too-kit.css`, logo i ikony z `design/brand/`. Ekrany odwzorowują makiety `design/mockups/too-*.html` (02 rozmowa, 04 pamięć, 05 kontekst, 06 wiadomości, 07 decyzje, 11 ustawienia, 12 dziennik). Ciemny motyw jest domyślny; jasny i systemowy w Ustawieniach → Wygląd.

- `src/styles/too.css` — kopia tokenów (wytwór generatora, bez gradientów spoza tożsamości Too),
- `src/styles/kit.css` — komponenty `too-*` z makiet (bez pasków makiet i krojów),
- `src/styles/application.css` — wyłącznie układ aplikacji (przedrostek `app-`),
- `public/fonts/` Inter, Figtree, Cascadia Code (WOFF2); `public/too-icons.svg` (zestaw ikon), `public/logo/`, `public/icon.svg`.

## Co działa

- Parowanie: klucz Ed25519 (WebCrypto, niewyeksportowywalny, IndexedDB) + kod jednorazowy; tryby „Pierwsze urządzenie” (kod rejestracji z serwera) i „Kolejne urządzenie” (kod ze sparowanego telefonu lub komputera); polecenia serwera są w bloku „Szczegóły”.
- Rozmowa ze strumieniowaniem, panel „Teraz”, historia rozmów. Kanał zdarzeń: **WebSocket `/ws` jako główny** (wyzwanie `auth.challenge` podpisywane kluczem urządzenia, wznowienie `lastEventId`), **SSE `GET /api/zdarzenia` jako zapas** (podpisane nagłówki, `Last-Event-ID`) — gdy `/ws` nie dochodzi do gotowości, klient przechodzi na SSE na 60 s i potem próbuje WebSocket ponownie.
- Pamięć (`/api/pamiec*`): szukanie po znaczeniu, rodzaje krótko/długo/proces, dodanie, poprawka, usunięcie z potwierdzeniem i „Cofnij” przez 30 s (`/api/audyt/{id}/cofnij`).
- Kontekst (`/api/kontekst`, `/api/koszt`, `/api/zlecenia`): zdanie podsumowania, kafle, najbliższe terminy, agenci.
- Wiadomości (poczta, `/api/poczta*`): poziom autonomii kategorii, wiadomość z poleceniem jako dane, szkic odpowiedzi, zatwierdzenie/cofnięcie w kolejce. SMS nie ma trasy listy w rdzeniu — nie jest pokazywany.
- Decyzje i agenci, Dziennik (oś czasu / tabela, filtry, cofnięcie, eksport CSV), Ustawienia: Wygląd, Autonomia, **Dostępy**, Urządzenia.
- Ustawienia → Dostępy (`docs/architecture/credential-vault.md`, `/api/dostepy*`): lista wg rodzaju, formularz wg rodzaju (poczta, komputer, serwer sudo, sesja), „Sprawdź”, „Odwołaj”, potwierdzenie krytyczne (`confirmation` podpisane kluczem urządzenia: `DANACO-TOO-CONFIRM-V1`, deviceId, `access.add`, SHA-256 kanonicznego ciała, czas). Sejf obsługują wyłącznie urządzenia poziomu `full`; urządzenie `browser` dostaje objaśnienie zamiast listy. Wartości sekretów nie są pokazywane, a pola formularza są zerowane po zapisie.
- Aplikacje: lista wersji testowych z `/releases/latest.json`.
- Układ mobilny (nawigacja dolna, lista/szczegół), motyw, rozmiar tekstu do 200 %, ograniczenie ruchu, klawiatura i fokus.

## Teksty

Wszystkie teksty widoczne dla użytkownika leżą w `src/text/pl.ts` (jedno źródło, typografia nakładana automatycznie: spacje niełamliwe po jednoliterowych wyrazach i przed jednostkami). Ten sam zestaw jest eksportowany do `contracts/text-pl.json` dla klientów Android, Windows i rozszerzenia (`node tools/export-texts.ts`; test `tests/text.test.ts` pilnuje zgodności pliku, typografii, słownictwa i długości etykiet). Błędy rdzenia są pokazywane według kodu z kontraktu (`TEKST.bledy.kody`): tytuł mówi, co się stało, opis — co zrobić; kod i komunikat serwera trafiają do rozwijanego bloku „Szczegóły” (`src/ui/text-html.ts`, styl `src/styles/text.css`).

## Polecenia

```
npm run build                    # vite build (dist/app/) + node tools/build-site.mjs --cel dist (witryna i pliki publiczne)
node tools/build-site.mjs --cel dist --strona-glowna-jako podglad-witryny/index.html   # podgląd strony głównej pod innym adresem
tsc --noEmit -p .                # typy
node --test tests/*.test.ts      # testy jednostkowe
node tools/export-texts.ts    # contracts/text-pl.json z src/text/pl.ts (--sprawdz: tylko kontrola)
node tests/e2e/e2e.cjs 4599 .    # E2E Playwright (atrapa rdzenia: mock-server.mjs + tests/integration/mocks/mock_core.py)
```

Wdrożenie: element `web` programu `danaco-release` (przepis `deploy/release.conf`, budowa `deploy/steps/build-web`): `sudo danaco-release build web`, `preview web` (https://test-too.danaco-group.pl), `promote web` (https://too.danaco-group.pl), `rollback web`. Opis: `deploy/README.md`. Makiety systemu projektowego (`/makiety/`) nie należą do tego wydania: mają źródło w `design/mockups` i własny element `design` programu `danaco-release`.

## Wdrożenie WebSocket

Caddy musi przekazywać `/ws*` do rdzenia (`danaco-config`, `danaco-server-config/services/caddy/nexus/sites/danaco-too.caddy`, blok `handle /ws*` z `read_timeout 24h`). Bez tego klient działa na zapasie SSE.
