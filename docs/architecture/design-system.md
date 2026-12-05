<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/architecture/design-system.md -->
<!-- Responsibility:   Documents design-system.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Danaco Too — karta systemu projektowego (rodzina Danaco Nexus)

Podgląd na żywo: https://too.danaco-group.pl/mockups/too-00-system.html (przełącznik motywu w prawym górnym rogu; `?theme=light` wymusza motyw jasny).

## 1. Zasada rodziny

Too dzieli z Nexusem fundamenty: neutralne granatowo-grafitowe (hue 272), iris jako kolor interakcji, Inter w interfejsie i Figtree w nagłówkach, promienie 4–28 px, szkło (`blur 20 px + saturate 140 %`), miękkie cienie i ruch „tłumaczy zmianę stanu, nigdy nie opóźnia pracy”. Domyślny jest **ciemny premium**; jasny jest pełnoprawnym wariantem.

Własna tożsamość Too:

| Element | Nexus | Too |
|---|---|---|
| Gradient marki | Aurora — morela, następnie róż, następnie iris, następnie niebo (ciepły) | **Zorza Too** — iris `#8A72FE`, następnie niebo `#3BA7FF`, następnie laguna `#2EE6C8` (chłodny) |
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

Źródło: `contracts/schemas/design-tokens.json` (DTCG; `$value` = jasny, `$extensions.too.mode.dark` = ciemny). Generator `tools/generate-tokens.mjs` emituje `packages/typescript/design-tokens/dist/too.css` (prefiks `--too-*`) i `packages/kotlin/design-tokens/Theme.kt`. Nowe w generatorze: gradienty (`--too-g-*`, `TooGradient`), szkło i rozmycia (`--too-glass`, `--too-blur-*`), krój nagłówków (`--too-font-heading`, `--too-ff-*`), kolory z alfą w Kotlinie (`#RRGGBBAA`, następnie `Color(0xAARRGGBB)`). Nazwy ról sprzed zmiany zostały zachowane, więc klienci (`apps/windows`, `apps/extension`) nie wymagają zmian w kodzie.

### Role kolorów (jasny / ciemny)

| Rola | Jasny | Ciemny | Użycie |
|---|---|---|---|
| `background` | `#F9FAFE` | `#0D0F17` | tło aplikacji |
| `surface` | `#FFFFFF` | `#191B25` | karta, panel |
| `surface-2` | `#EFF2FB` | `#1F2230` | dymek asystenta, uniesienie |
| `surface-inset` | `#E0E3EC` | `#08090F` | pole, pasek boczny |
| `glass` | `#FFFFFFB8` | `#11131DB8` | szkło (z blur) |
| `text` / `text-2` / `text-3` | `#191B25` / `#3F4350` / `#595D69` | `#F9FAFE` / `#C8CCD6` / `#9A9EA9` | tekst |
| `line` / `line-strong` | `#E0E3EC` / `#787B87` | `#292C37` / `#787B87` | obrysy (mocna ≥ 3 : 1) |
| `accent` | `#5F3ACD` | `#A298FE` | link, ikona aktywna |
| `accent-fill` | `#754DF7` | `#754DF7` | przycisk główny (z gradientem `aurora-fill`) |
| `too` / `too-background` | `#0A7468` / `#D7FBF4` | `#2EE6C8` / `#2EE6C824` | sygnatura: słucham, głos |
| `decision` / `decision-text` | `#FFBE45` / `#8A5300` | `#FFBE45` / `#FFD27A` | karty decyzji |
| `ok`, `warning`, `error` | `#037146`, `#825403`, `#D02A56` | `#44C384`, `#DF9728`, `#FE758B` | stany |
| `focus` | `#754DF7` | `#2EE6C8` | pierścień fokusu |

### Typografia

| Token | Komputer | Telefon | Krój |
|---|---|---|---|
| `display` | 56 px / 700 | 44 sp | Figtree, gradient Zorzy |
| `screen` | 28 px / 700 | 28 sp | Figtree |
| `title` | 20 px / 600 | 22 sp | Figtree |
| `large` · `base` · `small` | 16 · 14 · 13 px | 18 · 16 · 14 sp | Inter |
| `label` | 12 px / 600, wersaliki +8 % | 12 sp | Inter |
| `mono` | 13 px | 13 sp | Cascadia Code |

Kwoty i godziny: `font-variant-numeric: tabular-nums`. Kroje w makietach z plików woff2 Nexusa (`design/mockups/fonts/`).

### Promienie, cienie, ruch

Promienie `xs 4 · sm 6 · md 10 · lg 14 · xl 20 · xxl 28 · full` (zagnieżdżenie: wewnętrzny = zewnętrzny − odstęp). Cienie `1, 2, 3, window, glass, glow` — w ciemnym głębię buduje jaśniejsza powierzchnia i obrys 1 px. Ruch: `instant 80 · short 140 · normal 200 · moderate 280 · long 420 · mark 640 · breath 2400 ms`; krzywe `standard`, `enter`, `exit`, `spring` (jak Nexus). Przy `prefers-reduced-motion` czasy spadają do 0.

## 4. Komponenty (`design/mockups/too-kit.css`, przedrostek `too-`)

Przyciski `too-btn` (`--main` gradient Zorzy z poświatą, `--secondary`, `--quiet`, `--decision`, `--remove`; rozmiary `--small`, `--large`, `--icon`; stany wskazanie, wciśnięcie 0,97, fokus, nieaktywny 40 %, ładowanie), pola `too-field` (z błędem `--error`), `too-switch` (role=switch), `too-segment`, `too-tabs`, `too-levels` (autonomia 0–3), `too-badge` (ok, warning, error, accent, too, decision — zawsze z tekstem), `too-chip`, `too-kbd`, `too-progress`, `too-gauge`, `too-card`, `too-glass`, `too-tile`, `too-list`, `too-row-settings`, `too-timeline`, `too-message`, `too-skeleton`, `too-toast`, rozmowa (`too-thread`, `too-message--user/--assistant`, `too-source`, `too-typing`, `too-cursor`), `too-decision`, `too-composer`, `too-microphone`, głos (`too-wave`, `too-orb`, `too-pulsar`), ramki (`too-phone`, `too-window`, `too-side`, `too-navigation-bottom`), pasek makiet `too-mockup-bar` z przełącznikiem `too-theme`.

## 5. Biblioteka animacji

CSS (`too-kit.css`): `too-enter`, `too-appearance`, `too-slide-in`, `too-rotate`, `too-breath`, `too-wave`, `too-wave-ring`, `too-pulse`, `too-dots`, `too-blink`, `too-shine`, `too-flow`, `too-draw`; sekwencja `too-sequence` (krok 80 ms, jak `stagger` Nexusa). Stany głosu: **słucham** — kula oddycha + pulsar + fala; **myślę** — obracający się łuk Zorzy; **mówię** — fala w gradiencie + transkrypcja z kursorem laguny; **przerwano** — przerywana obwódka bez ruchu.

Lottie (`design/brand/animations/`, python-lottie): `too-mark-drawing.json` (ekran startowy, 2,4 s, 60 kl./s) i `too-mark-pulse.json` (pętla „mówię”, 2 s; różnica pierwszej i ostatniej klatki 0,49 %). Źródło: `too-mark-animation-source.svg` (grupy `signet`, `dot`).

## 6. Dostępność (WCAG 2.2 AA, oba motywy)

Zmierzono 23 pary (tabela w makiecie 00): tekst ≥ 4,5 : 1 (najniższe: plakietka „błąd” jasny 4,70; biały na końcu gradientu przycisku 4,94), obrysy i fokus ≥ 3 : 1 (najniższe: obrys kontrolki na wgłębieniu jasny 3,29). Stan nigdy nie jest podany samym kolorem (plakietka z tekstem, ikona, kształt). Cele: wskaźnik ≥ 32 px, dotyk ≥ 48 dp, tryb w samochodzie ≥ 88 dp. Ruch respektuje `prefers-reduced-motion`. Fokus widoczny (`:focus-visible`, laguna w ciemnym, iris w jasnym).

## 7. Makiety i zrzuty

`design/mockups/too-00…13-*.html` (00 system, 01 rozmowa telefon, 02 rozmowa komputer, 03 głos i samochód, 04 pamięć, 05 kontekst, 06 wiadomości, 07 decyzje i agenci, 08 przybornik krawędzi, 09 pomocnik kursora, 10 nakładka przeglądarki, 11 ustawienia, 12 dziennik działań, 13 powiadomienia). `too.css` i `logo` w katalogu makiet to dowiązania do wytworu generatora (`packages/typescript/design-tokens/dist/too.css`) i do `design/brand/logo`.

Zastosowany znak to `design/brand/logo/too-symbol.svg`.

Publikacja: element `design` programu `danaco-release` (budowa `deploy/steps/build-design` kopiuje `design/mockups` z rozwiązanymi dowiązaniami). Adres https://too.danaco-group.pl/mockups/ serwuje bieżące wydanie produkcji, https://test-too.danaco-group.pl/mockups/ wydanie etapu staging.

## 8. Układ katalogu `design/`

| Katalog | Zawartość |
|---|---|
| `design/brand/logo/` | sygnet i pełny znak (SVG) |
| `design/brand/icons/` | ikony aplikacji (PNG) |
| `design/brand/animations/` | animacje Lottie znaku i ich źródło SVG |
| `design/mockups/` | makiety HTML ekranów |

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
