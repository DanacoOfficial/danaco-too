# apps/extension — rozszerzenie przeglądarki Danaco Too

Manifest V3 z jednego źródła dla **Chromium** (Chrome, Edge: `side_panel`, service worker) i **Firefoksa** (`sidebar_action`, skrypt tła, `gecko.id` `too@danaco-group.pl`). Rdzeń: `https://too.danaco-group.pl`.

## Funkcje

| Funkcja | Realizacja |
|---|---|
| Logowanie | parowanie kodem jednorazowym (`POST /api/urzadzenia/rejestracja`), klucz Ed25519 niewyeksportowywalny w IndexedDB rozszerzenia; poziom urządzenia `browser` |
| Panel boczny z rozmową | ten sam kanał i API co klient webowy — kod z `apps/web/src/core` (klient `/api`, podpisy ADR-12, `/ws` z wyzwaniem `auth.challenge` i wznowieniem `lastEventId`, zapas SSE `GET /api/zdarzenia`, reduktory dymków) |
| „Zapytaj o tę stronę” | skrót `Alt+Shift+Y`, menu kontekstowe (strona / zaznaczenie), przycisk w panelu, przycisk w okienku; odczyt karty tylko przez `activeTab` z gestu użytkownika; **karta zgody** z podglądem (tytuł, adres, zaznaczenie, długości) i wyborem zakresu — nic nie wychodzi przed „Dołącz do pytania”; treść idzie jako blok `<<DANE-ZEWNETRZNE source=web trust=external …>>` (JSON, ograniczniki neutralizowane, znaki sterujące i niewidoczne usuwane, limity długości), kontekst jednorazowy |
| Skróty | `Alt+Shift+D` okienko „Dziś”, `Alt+Shift+O` panel (Chromium: komenda `otworz-panel`, Firefox: `_execute_sidebar_action`), `Alt+Shift+Y` zapytaj o tę stronę |
| Okienko „Dziś” | data i powitanie, terminy dnia (`/api/kontekst` + `/api/kalendarz?od&do`), decyzje, zatwierdzenia, poczta, agenci (`/api/stan`), przejście do rozmowy i „zapytaj o tę stronę” |
| Uprawnienia | `storage`, `activeTab`, `scripting`, `contextMenus` (+ `sidePanel` w Chromium); `host_permissions` wyłącznie adres rdzenia; brak skryptów treści, `tabs`, `<all_urls>`, uprawnień opcjonalnych |
| CSP | `script-src 'self'`, `style-src 'self'`, `connect-src` tylko rdzeń (`https` + `wss`); DOM budowany bez `innerHTML` |
| Wygląd | `src/wyglad/tokeny.css` — **plik podmienialny** z tokenami `--too-*` klienta webowego (`apps/web/src/styles/too.css`, a gdy powstanie — `marka.css`) i krojami; `src/wyglad/rozszerzenie.css` używa wyłącznie zmiennych `--too-*`; motyw ciemny domyślny, jasny przełącznikiem (wspólny dla panelu i okienka) |

## Podmiana tokenów wyglądu

```
node scripts/podmien-tokeny.mjs                               # z drzewa ../web
node scripts/podmien-tokeny.mjs --galaz=origin/web-client-3   # z gałęzi gita (bez przełączania drzewa)
node scripts/podmien-tokeny.mjs --zrodlo=/ścieżka/apps/web
```

Skrypt składa `tokeny.css` z `too.css`, `marka.css` (jeśli istnieje) i deklaracji `@font-face` klienta webowego oraz kopiuje użyte kroje do `src/wyglad/fonty/`.

## Układ

```
src/tlo.ts                 tło: menu kontekstowe, skróty (bez połączenia z rdzeniem)
src/panel.{html,ts}        panel boczny: logowanie, rozmowa, karta zgody
src/okienko.{html,ts}      okienko akcji „Dziś”
src/lib/                   sesja (klient i tożsamość z apps/web/src/core), rozmowa (sterownik WS/SSE), kontekst (blok danych),
                           przechwyt (activeTab), zlecenie i oczekujace (storage.session), przegladarka (sidePanel/sidebarAction), dzis, dom
src/wyglad/                tokeny.css (podmienialny), rozszerzenie.css, fonty/, ikony.svg (wstawiany do stron), sygnet.svg
scripts/budowa.mjs         esbuild + manifest (scripts/manifest.mjs) dla obu celów + paczki ZIP (scripts/zip.mjs, deterministyczne)
tests/unit/                node --test: kontekst, dzień, manifest i paczki produkcyjne
tests/e2e/                 Playwright (Chromium --load-extension), firefox.mjs (geckodriver, dodatek tymczasowy); atrapa rdzenia
                           = apps/web/tests/e2e/serwer-atrapy.mjs (podpisy Ed25519, /ws, SSE) + tests/integration/mocks/mock_core.py
```

## Polecenia (z katalogu aplikacji, na danaco-nexus)

```
pnpm install --frozen-lockfile
tsc --noEmit -p .
node scripts/budowa.mjs --pakuj          # dist/{chromium,firefox}, out/danaco-too-{chromium,firefox}-<wersja>.zip (limit 500 KB)
node --test tests/unit/
web-ext lint -s dist/firefox             # 0 błędów, 0 ostrzeżeń (lint Chromium zgłasza tylko reguły Firefoksa)
PLAYWRIGHT_BROWSERS_PATH=/danaco-nexus/danaco-programs/web/playwright node_modules/.bin/playwright test --config tests/e2e/playwright.config.mjs
node tests/e2e/firefox.mjs               # geckodriver + Firefox z pakietu Playwright
```

Zrzuty E2E: `out/zrzuty/{chromium,firefox}-*.png`. Kompilacja `--e2e` (adres atrapy, haczyki testowe) trafia tylko do `dist-e2e/`; `tests/unit/manifest.test.ts` sprawdza, że paczki produkcyjne ich nie zawierają.

## Instalacja ręczna

Chrome/Edge: `chrome://extensions` → Tryb dewelopera → Załaduj rozpakowane → katalog z rozpakowanym `danaco-too-chromium-<wersja>.zip`. Firefox: `about:debugging` → Ten Firefox → Załaduj tymczasowy dodatek → ZIP (trwała instalacja wymaga podpisu AMO).

## Ograniczenia

- Panel boczny i okienko nie są sterowalne z Playwrighta — w E2E ich strony są otwierane jako karty rozszerzenia; menu i skróty wywołuje haczyk testowy tła.
- Przycisk „Zapytaj o tę stronę” w panelu działa na karcie, dla której przeglądarka dała `activeTab` (otwarcie panelu skrótem, okienko, menu, `Alt+Shift+Y`); w innym wypadku panel podpowiada skrót.
- Rozszerzenie nie wykonuje działań krytycznych (poziom `browser`).
