<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# Danaco Too — karta systemu projektowego (rodzina Danaco Nexus)

Podgląd na żywo: https://too.danaco-group.pl/makiety/too-00-system.html (przełącznik motywu w prawym górnym rogu; `?motyw=jasny` wymusza motyw jasny).

## 1. Zasada rodziny

Too dzieli z Nexusem fundamenty: neutralne granatowo-grafitowe (hue 272), iris jako kolor interakcji, Inter w interfejsie i Figtree w nagłówkach, promienie 4–28 px, szkło (`blur 20 px + saturate 140 %`), miękkie cienie i ruch „tłumaczy zmianę stanu, nigdy nie opóźnia pracy”. Domyślny jest **ciemny premium**; jasny jest pełnoprawnym wariantem.

Własna tożsamość Too:

| Element | Nexus | Too |
|---|---|---|
| Gradient marki | Aurora — morela → róż → iris → niebo (ciepły) | **Zorza Too** — iris `#8A72FE` → niebo `#3BA7FF` → laguna `#2EE6C8` (chłodny) |
| Kolor sygnatury | iris | **laguna** — słuchanie, głos, aktywny asystent (`--too-too`) |
| Znak | łuk w gradientowym kaflu, „Nexus.” | ciemny szklany kafel ze świecącym pierścieniem „o.” |

## 2. Znak

Koncepcja: Too to rozmowa — ktoś, kto słucha, a potem działa. Trzy warianty (karta „Znak” w makiecie 00): A · fala „t” (odrzucony: przy 48 px słupki się zlewają), **B · pierścień z kropką „o.” (wybrany)**, C · dymek z „t” (odrzucony: za podobny do komunikatorów). Pierścień otwarty w prawym górnym ćwiartku to „o” i wskaźnik słuchania; kropka domyka nazwę jak w „Nexus.”. Ruch znaku: pierścień obraca się przy „myślę”, kropka pulsuje przy „mówię”.

Pliki (`design/brand/logo/`):

| Plik | Zastosowanie |
|---|---|
| `too-symbol.svg` | ikona aplikacji, ciemne tło (superelipsa, poświata, gradient Zorzy) |
| `too-symbol-light.svg` | sygnet na jasnym tle (ciemniejszy gradient dla kontrastu) |
| `too-symbol-mono.svg` | monochrom, kolor z `currentColor` (biały i czarny) |
| `too-logo-dark-background.svg`, `too-logo-light-background.svg` | pełny znak „danaco too” |
| `design/brand/icons/too-icon-{1024,512,192,48}.png`, `too-icon-light-512.png` | ikony PNG wyrenderowane z SVG (resvg) |

Pole ochronne = 2 × średnica kropki. Minimalny rozmiar sygnetu 16 px. Napis w pełnym znaku jest jeszcze tekstem (Figtree) — przed wydaniem zamienić na krzywe (`inkscape --export-text-to-path`).

## 3. Tokeny

Źródło: `contracts/design-tokens.json` (DTCG; `$value` = jasny, `$extensions.too.mode.dark` = ciemny). Generator `tools/generate-tokens.mjs` emituje `packages/typescript/design-tokens/dist/too.css` (prefiks `--too-*`) i `packages/kotlin/design-tokens/Theme.kt`. Nowe w generatorze: gradienty (`--too-g-*`, `TooGradient`), szkło i rozmycia (`--too-szklo`, `--too-blur-*`), krój nagłówków (`--too-font-naglowek`, `--too-ff-*`), kolory z alfą w Kotlinie (`#RRGGBBAA` → `Color(0xAARRGGBB)`). Nazwy ról sprzed zmiany zostały zachowane, więc klienci (`apps/windows`, `apps/extension`) nie wymagają zmian w kodzie.

### Role kolorów (jasny / ciemny)

| Rola | Jasny | Ciemny | Użycie |
|---|---|---|---|
| `tlo` | `#F9FAFE` | `#0D0F17` | tło aplikacji |
| `powierzchnia` | `#FFFFFF` | `#191B25` | karta, panel |
| `powierzchnia-2` | `#EFF2FB` | `#1F2230` | dymek asystenta, uniesienie |
| `powierzchnia-wglebiona` | `#E0E3EC` | `#08090F` | pole, pasek boczny |
| `szklo` | `#FFFFFFB8` | `#11131DB8` | szkło (z blur) |
| `tekst` / `tekst-2` / `tekst-3` | `#191B25` / `#3F4350` / `#595D69` | `#F9FAFE` / `#C8CCD6` / `#9A9EA9` | tekst |
| `linia` / `linia-mocna` | `#E0E3EC` / `#787B87` | `#292C37` / `#787B87` | obrysy (mocna ≥ 3 : 1) |
| `akcent` | `#5F3ACD` | `#A298FE` | link, ikona aktywna |
| `akcent-wyp` | `#754DF7` | `#754DF7` | przycisk główny (z gradientem `zorza-wyp`) |
| `too` / `too-tlo` | `#0A7468` / `#D7FBF4` | `#2EE6C8` / `#2EE6C824` | sygnatura: słucham, głos |
| `decyzja` / `decyzja-tekst` | `#FFBE45` / `#8A5300` | `#FFBE45` / `#FFD27A` | karty decyzji |
| `ok`, `uwaga`, `blad` | `#037146`, `#825403`, `#D02A56` | `#44C384`, `#DF9728`, `#FE758B` | stany |
| `ognisko` | `#754DF7` | `#2EE6C8` | pierścień fokusu |

### Typografia

| Token | Komputer | Telefon | Krój |
|---|---|---|---|
| `wystawa` | 56 px / 700 | 44 sp | Figtree, gradient Zorzy |
| `ekran` | 28 px / 700 | 28 sp | Figtree |
| `tytul` | 20 px / 600 | 22 sp | Figtree |
| `duzy` · `baza` · `maly` | 16 · 14 · 13 px | 18 · 16 · 14 sp | Inter |
| `etykieta` | 12 px / 600, wersaliki +8 % | 12 sp | Inter |
| `mono` | 13 px | 13 sp | Cascadia Code |

Kwoty i godziny: `font-variant-numeric: tabular-nums`. Kroje w makietach z plików woff2 Nexusa (`design/mockups/fonts/`).

### Promienie, cienie, ruch

Promienie `xs 4 · sm 6 · md 10 · lg 14 · xl 20 · xxl 28 · pelny` (zagnieżdżenie: wewnętrzny = zewnętrzny − odstęp). Cienie `1, 2, 3, okno, szklo, poswiata` — w ciemnym głębię buduje jaśniejsza powierzchnia i obrys 1 px. Ruch: `natychmiast 80 · krotki 140 · zwykly 200 · umiarkowany 280 · dlugi 420 · znak 640 · oddech 2400 ms`; krzywe `standard`, `wejscie`, `wyjscie`, `sprezyna` (jak Nexus). Przy `prefers-reduced-motion` czasy spadają do 0.

## 4. Komponenty (`design/mockups/too-kit.css`, przedrostek `too-`)

Przyciski `too-btn` (`--glowny` gradient Zorzy z poświatą, `--wtorny`, `--cichy`, `--decyzja`, `--usun`; rozmiary `--maly`, `--duzy`, `--ikona`; stany wskazanie, wciśnięcie 0,97, fokus, nieaktywny 40 %, ładowanie), pola `too-pole` (z błędem `--blad`), `too-przelacznik` (role=switch), `too-segment`, `too-zakladki`, `too-poziomy` (autonomia 0–3), `too-plakietka` (ok, uwaga, blad, akcent, too, decyzja — zawsze z tekstem), `too-chip`, `too-kbd`, `too-postep`, `too-miernik`, `too-karta`, `too-szklo`, `too-kafel`, `too-lista`, `too-wiersz-ustawien`, `too-os-czasu`, `too-komunikat`, `too-szkielet`, `too-toast`, rozmowa (`too-watek`, `too-wiad--uz/--as`, `too-zrodlo`, `too-pisanie`, `too-kursor`), `too-decyzja`, `too-kompozytor`, `too-mikrofon`, głos (`too-fala`, `too-kula`, `too-pulsar`), ramki (`too-telefon`, `too-okno`, `too-boczny`, `too-nawigacja-dol`), pasek makiet `too-makieta-pasek` z przełącznikiem `too-motyw`.

## 5. Biblioteka animacji

CSS (`too-kit.css`): `too-wejscie`, `too-pojawienie`, `too-wjazd`, `too-obrot`, `too-oddech`, `too-fala`, `too-fala-pierscien`, `too-puls`, `too-kropki`, `too-mrugniecie`, `too-polysk`, `too-przeplyw`, `too-rysowanie`; sekwencja `too-sekwencja` (krok 80 ms, jak `stagger` Nexusa). Stany głosu: **słucham** — kula oddycha + pulsar + fala; **myślę** — obracający się łuk Zorzy; **mówię** — fala w gradiencie + transkrypcja z kursorem laguny; **przerwano** — przerywana obwódka bez ruchu.

Lottie (`design/brand/animations/`, python-lottie): `too-mark-drawing.json` (ekran startowy, 2,4 s, 60 kl./s) i `too-mark-pulse.json` (pętla „mówię”, 2 s; różnica pierwszej i ostatniej klatki 0,49 %). Źródło: `too-mark-animation-source.svg` (grupy `sygnet`, `kropka`).

## 6. Dostępność (WCAG 2.2 AA, oba motywy)

Zmierzono 23 pary (tabela w makiecie 00): tekst ≥ 4,5 : 1 (najniższe: plakietka „błąd” jasny 4,70; biały na końcu gradientu przycisku 4,94), obrysy i fokus ≥ 3 : 1 (najniższe: obrys kontrolki na wgłębieniu jasny 3,29). Stan nigdy nie jest podany samym kolorem (plakietka z tekstem, ikona, kształt). Cele: wskaźnik ≥ 32 px, dotyk ≥ 48 dp, tryb w samochodzie ≥ 88 dp. Ruch respektuje `prefers-reduced-motion`. Fokus widoczny (`:focus-visible`, laguna w ciemnym, iris w jasnym).

## 7. Makiety i zrzuty

`design/mockups/too-00…13-*.html` (00 system, 01 rozmowa telefon, 02 rozmowa komputer, 03 głos i samochód, 04 pamięć, 05 kontekst, 06 wiadomości, 07 decyzje i agenci, 08 przybornik krawędzi, 09 pomocnik kursora, 10 nakładka przeglądarki, 11 ustawienia, 12 dziennik działań, 13 powiadomienia). `too.css` i `logo` w katalogu makiet to dowiązania do wytworu generatora (`packages/typescript/design-tokens/dist/too.css`) i do `design/brand/logo`. Zrzuty 1440 px (shot-scraper) w `design/screenshots/`, w tym warianty jasne 00, 01, 02.

Z makiet niezastosowanej identyfikacji (`design/mockups/identity/`) zostały strona `index.html`, arkusz, skrypt, kroje i zestaw ikon; znaki, plansze, ilustracje, zrzuty PNG i księga znaku w PDF zostały usunięte. Aktualny wygląd aplikacji pokazują zrzuty `design/screenshots/current/` (motyw ciemny `dark-*` i jasny `light-*`); zastosowany znak to `design/brand/logo/too-symbol.svg`. Niezastosowane koncepcje k1–k3 (`design/mockups/concepts/`) usunięto razem ze szkicami znaku i krojami.

Publikacja: element `design` programu `danaco-release` (budowa `deploy/build-design` kopiuje `design/mockups` z rozwiązanymi dowiązaniami). Adres https://too.danaco-group.pl/makiety/ serwuje bieżące wydanie produkcji, https://test-too.danaco-group.pl/makiety/ wydanie etapu staging.

## 8. Układ katalogu `design/`

| Katalog | Zawartość |
|---|---|
| `design/brand/logo/` | sygnet i pełny znak (SVG) |
| `design/brand/icons/` | ikony aplikacji (PNG) |
| `design/brand/animations/` | animacje Lottie znaku i ich źródło SVG |
| `design/mockups/` | makiety HTML ekranów, plansze identyfikacji |
| `design/screenshots/` | zrzuty makiet 1440 px |
| `design/screenshots/current/` | zrzuty działającego klienta w aktualnym wyglądzie (motyw ciemny i jasny) |
