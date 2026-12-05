<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           apps/web/README.md -->
<!-- Responsibility:   Documents README.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# apps/web — klient webowy Danaco Too

SPA w TypeScript bez frameworka (komponenty `too-*`, bundler Vite) oraz witryna produktu. Wynik budowy: statyczny katalog `dist/` publikowany pod `https://too.danaco-group.pl/`:

| Adres | Zawartość | Źródło |
|---|---|---|
| `/` | witryna produktu (strona główna: start, funkcje, platformy, bezpieczeństwo, pytania, stopka) | `site/` (komponenty `site/components/<name>/`, punkty montowania `site/pages/`, arkusze `site/styles/`, zasoby `site/assets/` i `/site/`), budowa `tools/build-site.mjs` |
| `/app/` | aplikacja web (base `/app/`, trasy po `#`) | `src/`, `index.html`, `vite build` i `dist/app/` |
| `/pobierz/`, `/polityka-prywatnosci/` | strony pobierania, instalacji, weryfikacji; polityka prywatności | `public/download/`, `site/pages/privacy-policy/` (katalogi źródłowe mają nazwy angielskie; budowa zapisuje je pod polskimi adresami według tabeli `ADDRESSES` w `tools/build-site.mjs`) |
| `/fonts/`, `/logo/`, `/too-icons.svg`, `/icon.svg` | pliki publiczne wspólne dla witryny i aplikacji | `public/` (kopiowane przez budowę witryny; `publicDir: false` w Vite) |

Stare adresy aplikacji `/#<screen>` przekierowuje komponent `app-redirect` do `/app/#<screen>`. Konfiguracja Caddy: `danaco-config`, `danaco-server-config/services/caddy/nexus/sites/danaco-too.caddy` (blok `handle /app/*` z zapasowym `/app/index.html`).

## Pierwsze urządzenie

Ekran parowania ma dwa tryby: **Pierwsze urządzenie** (domyślny dla przeglądarki bez tożsamości; adres `/app/#pierwsze-urzadzenie`) — kod rejestracji wydany na serwerze poleceniem `tools/registration-code.sh` z katalogu głównego repozytorium (uruchamia `python -m danaco_too.admin pair` w środowisku jednostki `danaco-too.service`), oraz **Kolejne urządzenie** (domyślny po odłączeniu; adres `/app/#kolejne-urzadzenie`) — kod parowania z Ustawień sparowanego urządzenia. Rdzeń przyjmuje oba kody tą samą trasą `POST /api/devices/registration`; przeglądarka dostaje poziom `browser`.

## Wygląd

System projektowy Too: tokeny `--too-*` z `packages/typescript/design-tokens/dist/too.css` (źródło: `contracts/schemas/design-tokens.json`), zestaw komponentów `too-kit.css`, logo i ikony z `design/brand/`. Ekrany odwzorowują makiety `design/mockups/too-*.html` (02 rozmowa, 04 pamięć, 05 kontekst, 06 wiadomości, 07 decyzje, 11 ustawienia, 12 dziennik). Ciemny motyw jest domyślny; jasny i systemowy w Ustawieniach, następnie Wygląd.

- `src/styles/too.css` — kopia tokenów (wytwór generatora, bez gradientów spoza tożsamości Too),
- `src/styles/kit.css` — komponenty `too-*` z makiet (bez pasków makiet i krojów),
- `src/styles/application.css` — wyłącznie układ aplikacji (przedrostek `app-`),
- `public/fonts/` Inter, Figtree, Cascadia Code (WOFF2); `public/too-icons.svg` (zestaw ikon), `public/logo/`, `public/icon.svg`.

## Co działa

- Parowanie: klucz Ed25519 (WebCrypto, niewyeksportowywalny, IndexedDB) + kod jednorazowy; tryby „Pierwsze urządzenie” (kod rejestracji z serwera) i „Kolejne urządzenie” (kod ze sparowanego telefonu lub komputera); polecenia serwera są w bloku „Szczegóły”.
- Rozmowa ze strumieniowaniem, panel „Teraz”, historia rozmów. Kanał zdarzeń: **WebSocket `/ws` jako główny** (wyzwanie `auth.challenge` podpisywane kluczem urządzenia, wznowienie `lastEventId`), **SSE `GET /api/events` jako zapas** (podpisane nagłówki, `Last-Event-ID`) — gdy `/ws` nie dochodzi do gotowości, klient przechodzi na SSE na 60 s i potem próbuje WebSocket ponownie.
- Pamięć (`/api/memory*`): szukanie po znaczeniu, rodzaje krótko/długo/proces, dodanie, poprawka, usunięcie z potwierdzeniem i „Cofnij” przez 30 s (`/api/audit/{id}/undo`).
- Kontekst (`/api/context`, `/api/cost`, `/api/work-orders`): zdanie podsumowania, kafle, najbliższe terminy, agenci.
- Wiadomości (poczta, `/api/mail*`): poziom autonomii kategorii, wiadomość z poleceniem jako dane, szkic odpowiedzi, zatwierdzenie/cofnięcie w kolejce. SMS nie ma trasy listy w rdzeniu — nie jest pokazywany.
- Decyzje i agenci, Dziennik (oś czasu / tabela, filtry, cofnięcie, eksport CSV), Ustawienia: Wygląd, Autonomia, **Dostępy**, Urządzenia.
- Ustawienia > Dostępy (`docs/architecture/credential-store.md`, `/api/credentials*`): lista według rodzaju, formularz według rodzaju (poczta, komputer, serwer sudo, sesja), „Sprawdź”, „Odwołaj”, potwierdzenie krytyczne (`confirmation` podpisane kluczem urządzenia: `DANACO-TOO-CONFIRM-V1`, deviceId, `access.add`, SHA-256 kanonicznego ciała, czas). Magazyn poświadczeń obsługują wyłącznie urządzenia poziomu `full`; urządzenie `browser` dostaje objaśnienie zamiast listy. Wartości sekretów nie są pokazywane, a pola formularza są zerowane po zapisie.
- Aplikacje: lista wersji testowych z `/releases/latest.json`.
- Układ mobilny (nawigacja dolna, lista/szczegół), motyw, rozmiar tekstu do 200 %, ograniczenie ruchu, klawiatura i fokus.

## Teksty

Wszystkie teksty widoczne dla użytkownika leżą w `src/text/pl.ts` (jedno źródło, typografia nakładana automatycznie: spacje niełamliwe po jednoliterowych wyrazach i przed jednostkami). Ten sam zestaw jest eksportowany do `contracts/schemas/text-pl.json` dla klientów Android, Windows i rozszerzenia (`node tools/export-texts.ts`; test `tests/text.test.ts` pilnuje zgodności pliku, typografii, słownictwa i długości etykiet). Błędy rdzenia są pokazywane według kodu z kontraktu (`TEXT.errors.codes`): tytuł mówi, co się stało, opis — co zrobić; kod i komunikat serwera trafiają do rozwijanego bloku „Szczegóły” (`src/ui/text-html.ts`, styl `src/styles/text.css`).

## Polecenia

```
npm run build                    # vite build (dist/app/) + node tools/build-site.mjs --target dist (witryna i pliki publiczne)
node tools/build-site.mjs --target dist --main-page-as podglad-witryny/index.html   # podgląd strony głównej pod innym adresem
tsc --noEmit -p .                # typy
node --test tests/*.test.ts      # testy jednostkowe
node tools/export-texts.ts    # contracts/schemas/text-pl.json z src/text/pl.ts (--check: tylko kontrola)
node tests/e2e/e2e.cjs 4599 .    # E2E Playwright (mock rdzenia: mock-server.mjs + tests/integration/mocks/mock_core.py)
```

Wdrożenie: element `web` programu `danaco-release` (przepis `deploy/release.conf`, budowa `deploy/steps/build-web`): `danaco-release build web` (z uprawnieniami operatora), `preview web` (https://test-too.danaco-group.pl), `promote web` (https://too.danaco-group.pl), `rollback web`. Opis: `deploy/README.md`. Makiety systemu projektowego (`/mockups/`) nie należą do tego wydania: mają źródło w `design/mockups` i własny element `design` programu `danaco-release`.

## Wdrożenie WebSocket

Caddy musi przekazywać `/ws*` do rdzenia (`danaco-config`, `danaco-server-config/services/caddy/nexus/sites/danaco-too.caddy`, blok `handle /ws*` z `read_timeout 24h`). Bez tego klient działa na zapasie SSE.

## Komponenty witryny (`site/components`)

Witryna produktu składa się z komponentów statycznych bez JavaScriptu i zdarzeń, z wyjątkiem wskazanych niżej.

| Komponent | Zawartość |
|---|---|
| `app-redirect` | moduł bez widoku montowany na stronie głównej; aplikacja web działa pod `/app/` (trasy w części `#…` adresu), a stare odnośniki `/#conversation`, `/#settings/accesses` przekierowuje do `/app/#…` przez `location.replace`; kotwice sekcji witryny zostają na miejscu; ścieżki inne niż `/` obsługuje Caddy (`too.caddy`) |
| `page-header` | przyklejony pasek: sygnet i nazwa, nawigacja (Funkcje, Platformy, Bezpieczeństwo, Pytania, Pobierz, Instrukcje), przycisk „Otwórz Danaco Too” (`/app/`); `page-header.js` rozwija menu na ekranach do 960 px (`aria-expanded`, Escape zamyka) i oznacza bieżącą stronę `aria-current` |
| `hero-section` | plakietka, hasło z gradientem zorzy, opis wartości, przyciski „Pobierz” (`/pobierz/index.html`) i „Otwórz w przeglądarce” (`/app/`), trzy fakty oraz scena: zrzut aplikacji web (Kontekst, `srcset` 720/1360, `fetchpriority="high"`) i zrzut telefonu (Pamięć) |
| `features-section` | sekcja `#funkcje`: osiem kafli (asystent głosowy, pamięć, kontekst, decyzje do zatwierdzenia, wiadomości, dostępy i magazyn poświadczeń, telefon w tle i z bocznego przycisku, komputer: zasobnik, panel z krawędzi, plugin przeglądarki); ikony ze wspólnego zestawu `/too-icons.svg` |
| `platforms-section` | sekcja `#platformy`: karty Android, Windows, plugin przeglądarki i aplikacja web; zrzut WebP z `srcset` i `loading="lazy"`, opis wymagań, przycisk pobierania (kotwice kart na `/pobierz/index.html`, gdzie odnośniki do plików uzupełnia manifest wydania) i instrukcja instalacji |
| `security-section` | sekcja `#bezpieczenstwo`: klucze urządzeń, szyfrowanie, audyt i podpisy wydań, z odnośnikiem do instrukcji weryfikacji plików |
| `faq-section` | sekcja `#pytania`: sześć pytań (pierwsze logowanie, kolejne urządzenie, instalacja, zgoda na działania, zgubiony telefon, weryfikacja plików) na elementach `details` i `summary`; działa bez JavaScriptu i z klawiatury |
| `legal-document` | treść i skład strony `/polityka-prywatnosci/index.html` (element `main` z artykułem) |
| `page-footer` | stopka (`#kontakt`): marka, odnośniki produktu i pomocy, adres pomocy technicznej, polityka prywatności i dane rejestrowe Danaco Holding Group Sp. z o.o. |

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
