# apps/web — klient webowy Danaco Too

SPA w TypeScript bez frameworka (komponenty `too-*`, bundler Vite). Wynik budowy: statyczny katalog `dist/`, publikowany pod `https://too.danaco-group.pl/`.

## Wygląd

System projektowy Too (gałąź `design-too`, dawniej `design-nexus`): tokeny `--too-*` z `packages/typescript/design-tokens/dist/too.css` (źródło: `contracts/design-tokens.json`), zestaw komponentów `too-kit.css`, logo i ikony z `docs/design/`. Ekrany odwzorowują makiety `docs/design/makiety/too-*.html` (02 rozmowa, 04 pamięć, 05 kontekst, 06 wiadomości, 07 decyzje, 11 ustawienia, 12 dziennik). Ciemny motyw jest domyślny; jasny i systemowy w Ustawieniach → Wygląd.

- `src/styles/too.css` — kopia tokenów (wytwór generatora, bez gradientów spoza tożsamości Too),
- `src/styles/zestaw.css` — komponenty `too-*` z makiet (bez pasków makiet i krojów),
- `src/styles/aplikacja.css` — wyłącznie układ aplikacji (przedrostek `app-`),
- `public/fonty/` Inter, Figtree, Cascadia Code (WOFF2); `public/too-ikony.svg` (zestaw ikon), `public/logo/`, `public/ikona.svg`.

## Co działa

- Parowanie: klucz Ed25519 (WebCrypto, niewyeksportowywalny, IndexedDB) + kod jednorazowy; ekran opisuje, że kod wystawia Danaco Official (`python -m danaco_too.admin pair` lub zaufane urządzenie).
- Rozmowa ze strumieniowaniem, panel „Teraz”, historia rozmów. Kanał zdarzeń: **WebSocket `/ws` jako główny** (wyzwanie `auth.challenge` podpisywane kluczem urządzenia, wznowienie `lastEventId`), **SSE `GET /api/zdarzenia` jako zapas** (podpisane nagłówki, `Last-Event-ID`) — gdy `/ws` nie dochodzi do gotowości, klient przechodzi na SSE na 60 s i potem próbuje WebSocket ponownie.
- Pamięć (`/api/pamiec*`): szukanie po znaczeniu, rodzaje krótko/długo/proces, dodanie, poprawka, usunięcie z potwierdzeniem i „Cofnij” przez 30 s (`/api/audyt/{id}/cofnij`).
- Kontekst (`/api/kontekst`, `/api/koszt`, `/api/zlecenia`): zdanie podsumowania, kafle, najbliższe terminy, agenci.
- Wiadomości (poczta, `/api/poczta*`): poziom autonomii kategorii, wiadomość z poleceniem jako dane, szkic odpowiedzi, zatwierdzenie/cofnięcie w kolejce. SMS nie ma trasy listy w rdzeniu — nie jest pokazywany.
- Decyzje i agenci, Dziennik (oś czasu / tabela, filtry, cofnięcie, eksport CSV), Ustawienia: Wygląd, Autonomia, **Dostępy**, Urządzenia.
- Ustawienia → Dostępy (`docs/design/dostepy.md`, `/api/dostepy*`): lista wg rodzaju, formularz wg rodzaju (poczta, komputer, serwer sudo, sesja), „Sprawdź”, „Odwołaj”, potwierdzenie krytyczne (`confirmation` podpisane kluczem urządzenia: `DANACO-TOO-CONFIRM-V1`, deviceId, `access.add`, SHA-256 kanonicznego ciała, czas). Sejf obsługują wyłącznie urządzenia poziomu `full`; urządzenie `browser` dostaje objaśnienie zamiast listy. Wartości sekretów nie są pokazywane, a pola formularza są zerowane po zapisie.
- Aplikacje: lista wersji testowych z `/releases/latest.json`.
- Układ mobilny (nawigacja dolna, lista/szczegół), motyw, rozmiar tekstu do 200 %, ograniczenie ruchu, klawiatura i fokus.

## Polecenia

```
vite build                       # dist/ (z apps/web)
tsc --noEmit -p .                # typy
node --test tests/*.test.ts      # testy jednostkowe
node tests/e2e/e2e.cjs 4599 .    # E2E Playwright (atrapa rdzenia: serwer-atrapy.mjs + tests/integration/mocks/mock_core.py)
tools/publish.sh [-n]            # publikacja dist/ do data/www (rsync --delete bez makiet/, prawa i właściciel)
```

`tools/publish.sh` nie dotyka `makiety/` (podgląd systemu projektowego) ani `public-releases/` (osobny katalog wydań), ustawia `admin:danaco-too`, pliki 0644, katalogi 0755, kopiuje `index.html` na końcu i na koniec sprawdza `/`, `/makiety/too-00-system.html` i `/releases/latest.json` (kod 200).

## Wdrożenie WebSocket

Caddy musi przekazywać `/ws*` do rdzenia (`danaco-config`, `danaco-serwer-config/services/caddy/server/witryny/too.caddy`, blok `handle /ws*` z `read_timeout 24h`). Bez tego klient działa na zapasie SSE.
