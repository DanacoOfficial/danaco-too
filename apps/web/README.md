# apps/web — klient webowy Danaco Too

SPA w TypeScript bez frameworka (komponenty `too-*`, bundler Vite). Wynik budowy: statyczny katalog `dist/`, publikowany pod `https://too.danaco-group.pl/`.

## Co działa

- Parowanie: klucz Ed25519 (WebCrypto, niewyeksportowywalny, IndexedDB) + kod jednorazowy; ekran opisuje, że kod wystawia Danaco Official (`python -m danaco_too.admin pair` lub zaufane urządzenie).
- Rozmowa ze strumieniowaniem (SSE `GET /api/zdarzenia` z podpisanymi nagłówkami, wznowienie `Last-Event-ID`), historia rozmów.
- Decyzje i agenci (widok, polecenie do sesji), dziennik działań, ustawienia (poziomy autonomii, wygląd, urządzenie).
- Sekcja „Aplikacje”: lista wersji testowych z `/releases/latest.json`.
- Obsługa błędów i braku połączenia (pasek offline, kolejka wiadomości, ponowienie), klawiatura i fokus, motyw ciemny/jasny.

Gniazdo WebSocket `/ws` nie jest wystawione przez Caddy (`too.caddy` przekazuje tylko `/api/*` i `/v1/*`), dlatego klient używa SSE przez `fetch` (nagłówki podpisu niemożliwe w WebSocket przeglądarki).

## Polecenia

```
vite build                       # dist/ (z apps/web)
tsc --noEmit -p .                # typy
node --test tests/*.test.ts      # testy jednostkowe
node tests/e2e/e2e.cjs 4599 .    # E2E Playwright (atrapa rdzenia: serwer-atrapy.mjs + tests/integration/mocks/mock_core.py)
```

Wygląd: tokeny systemu projektowego w `src/styles/tokeny-nexus.css` (tymczasowo tokeny Nexusa; do zamiany na tokeny Too z gałęzi `design-nexus`) i `src/styles/wyglad.css`. Czcionki Inter i Figtree (podzbiór WOFF2 z polskimi znakami) w `public/fonty/`.
