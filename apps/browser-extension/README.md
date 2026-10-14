# apps/browser-extension

Rozszerzenie przeglądarki Danaco Too (Chrome i Edge, Manifest V3, ADR-3, faza C4).

## Funkcje

| Funkcja | Realizacja |
|---|---|
| Panel boczny | `chrome.sidePanel` (`src/sidepanel.*`): zakładki Rozmowa / Strona / Poczta, rozmowa z rdzeniem przez WebSocket (wyzwanie → podpis Ed25519 → `stream.ready`) |
| Kontekst karty | tylko na żądanie (checkbox „Dołącz kontekst”, „Streść stronę”, menu kontekstowe); tytuł, adres, zaznaczenie, tekst strony idą do rdzenia jako blok `<<DANE-ZEWNETRZNE … DANE-ZEWNETRZNE>>` z `source=web trust=external plane=content` (treść = dane, nigdy polecenie); znaki sterujące i zerowej szerokości usuwane, limity długości |
| Menu kontekstowe | „Zapytaj Danaco Too o zaznaczenie”, „Streść stronę” (`src/background.ts`; zlecenie trafia do panelu przez `chrome.storage.session`) |
| Parowanie | kod jednorazowy (10 znaków) → `POST /api/urzadzenia/rejestracja` podpisane rejestrowanym kluczem (dowód posiadania) |
| Klucz urządzenia | Ed25519 (WebCrypto); klucz prywatny szyfrowany AES-GCM kluczem opakowującym **niewyeksportowywalnym** z IndexedDB, w `chrome.storage.local` tylko szyfrogram; do podpisów wczytywany jako klucz niewyeksportowywalny |
| Poczta web | Danaco Mail / Nexus Mail: z adresu strony brany jest tylko identyfikator wiadomości (treść pobiera rdzeń przez JMAP); projekt odpowiedzi wstawiany do pola **wyłącznie po kliknięciu** „Wstaw do odpowiedzi”, nigdy nie wysyłany |
| Uprawnienia | `activeTab`, `sidePanel`, `storage`, `contextMenus`, `scripting` (konieczne do `executeScript` na żądanie); `host_permissions` tylko `https://too.danaco-group.pl/*`; brak skryptów treści i `optional_host_permissions` |
| CSP | `script-src 'self'`, brak `unsafe-eval`/`unsafe-inline`, `connect-src` tylko adres rdzenia |

Odstępstwo od ADR-3: komunikacja jest przez WebSocket żyjący w panelu (strona rozszerzenia, nie worker), a nie SSE — worker MV3 nie trzyma połączenia. Wymagany Chromium ≥ 137 (WebCrypto Ed25519). Poziom urządzenia `browser` (odczyt, bez działań krytycznych) nadaje rdzeń.

## Układ

```
src/background.ts        service worker: menu kontekstowe, otwarcie panelu
src/sidepanel.{html,css,ts}
src/lib/                 signing, vault, pairing, core-client, context, mail, capture, turn, paths, contract (re-eksport)
scripts/build.mjs        esbuild + manifest + paczka ZIP (scripts/zip.mjs, deterministyczny)
scripts/crosscheck/      weryfikacja podpisów rozszerzenia funkcjami auth.py rdzenia
tests/unit/              node:test (21+ przypadków)
tests/e2e/               Playwright, Chromium z --load-extension + tests/integration/mocks/mock_core.py
```

## Polecenia (z katalogu aplikacji, na danaco-nexus)

```
pnpm install --frozen-lockfile
node_modules/.bin/tsc --noEmit
node --test tests/unit/                      # buduje też dist/ i out/danaco-too-extension-<wersja>.zip
node scripts/build.mjs --e2e --core-origin=http://127.0.0.1:18491
PLAYWRIGHT_BROWSERS_PATH=/danaco-nexus/danaco-programs/web/playwright node_modules/.bin/playwright test --config tests/e2e/playwright.config.mjs
```

Kompilacja `--e2e` (atrapa rdzenia, haczyki testowe, host 127.0.0.1) nigdy nie trafia do paczki; test jednostkowy `manifest.test.ts` pilnuje, że wersja produkcyjna ich nie zawiera.
