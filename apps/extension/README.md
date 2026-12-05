<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           apps/extension/README.md -->
<!-- Responsibility:   Documents README.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# apps/extension — rozszerzenie przeglądarki Danaco Too

Manifest w wersji 3 z jednego źródła dla **Chromium** (Chrome, Edge: `side_panel`, service worker) i **Firefoksa** (`sidebar_action`, skrypt tła, `gecko.id` `too@danaco-group.pl`). Rdzeń: `https://too.danaco-group.pl`.

## Funkcje

| Funkcja | Realizacja |
|---|---|
| Logowanie | parowanie kodem jednorazowym (`POST /api/devices/registration`), klucz Ed25519 niewyeksportowywalny w IndexedDB rozszerzenia; poziom urządzenia `browser` |
| Panel boczny z rozmową | ten sam kanał i API co klient webowy — kod z `apps/web/src/core` (klient `/api`, podpisy z decyzji „Uwierzytelnienie urządzeń”, `/ws` z wyzwaniem `auth.challenge` i wznowieniem `lastEventId`, zapas SSE `GET /api/events`, reduktory dymków) |
| „Zapytaj o tę stronę” | skrót `Alt+Shift+Y`, menu kontekstowe (strona / zaznaczenie), przycisk w okienku; odczyt karty tylko przez `activeTab` z gestu użytkownika (przycisk w panelu działa wyłącznie na karcie, dla której dostęp już przyznano — inaczej panel podpowiada skrót lub menu); **karta zgody** z podglądem (tytuł, adres, zaznaczenie, długości) i wyborem zakresu — nic nie wychodzi przed „Dołącz do pytania”; treść idzie jako blok `<<EXTERNAL-DATA source=web trust=external …>>` (JSON, ograniczniki neutralizowane, znaki sterujące i niewidoczne usuwane, limity długości), kontekst jednorazowy |
| Skróty | `Alt+Shift+D` okienko „Dziś”, `Alt+Shift+O` panel (Chromium: komenda `open-panel`, Firefox: `_execute_sidebar_action`), `Alt+Shift+Y` zapytaj o tę stronę, `Alt+Shift+M` rozmowa głosowa (komenda `conversation-voice`) |
| Rozmowa głosowa | przycisk mikrofonu w kompozytorze panelu i skrót `Alt+Shift+M`: nagranie w dokumencie panelu (`getUserMedia` + `MediaRecorder`, WebM/Opus w Chromium, Ogg/Opus w Firefoksie), koniec wypowiedzi po 1,2 s ciszy (VAD po energii, `src/lib/voice-logic.ts`, `src/lib/recorder.ts`), rozpoznanie przez rdzeń `POST /api/voice/recognize` (voice.stt, podpis Ed25519 nad bajtami nagrania), tekst wysyłany zwykłą wiadomością, odpowiedź czytana przez `POST /api/voice/synthesize` (voice.tts, `media-src blob:`); panel boczny nie pokazuje pytania o zgodę — przy stanie „prompt” otwiera kartę `consent.html`, po zgodzie panel sam zaczyna słuchać; komunikaty: brak zgody, brak mikrofonu, mikrofon zajęty, cisza, błąd rozpoznania, mowa wyłączona na serwerze, brak połączenia (teksty `TEXT.deviceFeatures.voice`) |
| Okno odłączone | przycisk „Odłącz panel do okna”: `chrome.windows.create` typu `popup` z `panel.html?window=1` (na przykład na drugim monitorze), położenie i rozmiar zapamiętane w `chrome.storage.local` (`too-window-location`), drugie kliknięcie wysuwa istniejące okno; w oknie „Wróć do panelu bocznego”; skrót `Alt+Shift+M` przy otwartym oknie kieruje rozmowę głosową do niego |
| Okienko „Dziś” | data i powitanie, terminy dnia (`/api/context` + `/api/calendar?from&to`), decyzje, zatwierdzenia, poczta, agenci (`/api/status`), przejście do rozmowy i „zapytaj o tę stronę” |
| Uprawnienia | `storage`, `activeTab`, `scripting`, `contextMenus` (+ `sidePanel` w Chromium); `host_permissions` wyłącznie adres rdzenia; brak skryptów treści, `tabs`, `<all_urls>`, uprawnień opcjonalnych |
| CSP | `script-src 'self'`, `style-src 'self'`, `connect-src` tylko rdzeń (`https` + `wss`); DOM budowany bez `innerHTML` |
| Wygląd | `src/appearance/tokens.css` — **plik podmienialny** z tokenami `--too-*` klienta webowego (`packages/typescript/design-tokens/dist/too.css`) i krojami; `src/appearance/extension.css` używa wyłącznie zmiennych `--too-*`; motyw ciemny domyślny, jasny przełącznikiem (wspólny dla panelu i okienka) |

## Podmiana tokenów wyglądu

```
node scripts/sync-tokens.mjs                               # z drzewa ../web
node scripts/sync-tokens.mjs --branch=origin/main   # z gałęzi gita (bez przełączania drzewa)
node scripts/sync-tokens.mjs --source=/ścieżka/apps/web
```

Skrypt składa `tokens.css` z `too.css` i deklaracji `@font-face` klienta webowego oraz kopiuje użyte kroje do `src/appearance/fonts/`.

## Układ

```
src/background.ts                 tło: menu kontekstowe, skróty (bez połączenia z rdzeniem)
src/panel.{html,ts}        panel boczny: logowanie, rozmowa, karta zgody
src/popup.{html,ts}        okienko akcji „Dziś”
src/consent.{html,ts}      karta zgody na mikrofon
src/lib/                   sesja (klient i tożsamość z apps/web/src/core), rozmowa (sterownik WS/SSE), kontekst (blok danych),
                           przechwyt (activeTab), zlecenie i oczekujace (storage.session), przegladarka (sidePanel/sidebarAction), dzis, dom
src/appearance/                tokens.css (podmienialny), extension.css, fonts/, icons.svg (wstawiany do stron), symbol.svg
scripts/build.mjs         esbuild + manifest (scripts/manifest.mjs) dla obu celów + paczki ZIP (scripts/zip.mjs, deterministyczne)
tests/unit/                node --test: kontekst, dzień, manifest i paczki produkcyjne
tests/e2e/                 Playwright (Chromium --load-extension), firefox.mjs (geckodriver, dodatek tymczasowy); atrapa rdzenia
                           = apps/web/tests/e2e/mock-server.mjs (podpisy Ed25519, /ws, SSE) + tests/integration/mocks/mock_core.py
```

## Polecenia (z katalogu aplikacji, na danaco-nexus)

```
pnpm install --frozen-lockfile
tsc --noEmit -p .
node scripts/build.mjs --pack          # dist/{chromium,firefox}, out/danaco-too-{chromium,firefox}-<wersja>.zip (limit 500 KB)
node --test tests/unit/
web-ext lint -s dist/firefox             # 0 błędów, 0 ostrzeżeń (lint Chromium zgłasza tylko reguły Firefoksa)
PLAYWRIGHT_BROWSERS_PATH=/danaco-nexus/danaco-programs/web/playwright node_modules/.bin/playwright test --config tests/e2e/playwright.config.mjs
node tests/e2e/firefox.mjs               # geckodriver + Firefox z pakietu Playwright
```

Zrzuty E2E: `out/screenshots/{chromium,firefox}-*.png`. Kompilacja `--e2e` (adres atrapy, haczyki testowe) trafia tylko do `dist-e2e/`; `tests/unit/manifest.test.ts` sprawdza, że paczki produkcyjne ich nie zawierają.

## Instalacja ręczna

Chrome/Edge: `chrome://extensions` > Tryb dewelopera > Załaduj rozpakowane > katalog z rozpakowanym `danaco-too-chromium-<version>.zip`. Firefox: `about:debugging` > Ten Firefox > Załaduj tymczasowy dodatek > ZIP (trwała instalacja wymaga podpisu AMO).

## Ograniczenia

- Panel boczny i okienko nie są sterowalne z Playwrighta — w E2E ich strony są otwierane jako karty rozszerzenia; menu i skróty wywołuje haczyk testowy tła.
- Przycisk „Zapytaj o tę stronę” w panelu nie otrzymuje `activeTab` (przeglądarka przyznaje go tylko ikonie okienka, menu kontekstowemu i skrótom), a manifest nie deklaruje uprawnień opcjonalnych. Działa więc wyłącznie na karcie, dla której dostęp już przyznano (otwarcie panelu skrótem, okienko, menu, `Alt+Shift+Y`); w innym wypadku panel pokazuje komunikat „Użyj skrótu Alt+Shift+Y lub menu kontekstowego, aby zapytać o tę stronę.” zamiast błędu. W oknie odłączonym karta jest szukana w oknie przeglądarki (`tabs.query({active:true, windowId})`), nie w oknie panelu. Haczyk `e2eTargetTab` działa tylko w kompilacji testowej.
- Rozszerzenie nie wykonuje działań krytycznych (poziom `browser`).

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
