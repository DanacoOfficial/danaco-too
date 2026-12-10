<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           apps/windows/README.md -->
<!-- Responsibility:   Documents README.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# apps/windows — Danaco Too na Windows (Tauri 2)

Okno główne to **klient webowy `apps/web`** (te same ekrany: rozmowa ze strumieniem, kontekst, decyzje, wiadomości, pamięć,
dziennik, historia, aplikacje, ustawienia z dostępami) uruchomiony w WebView2. Warstwa natywna (`src-tauri/`, Rust) daje
to, czego przeglądarka nie ma: tożsamość urządzenia w Menedżerze poświadczeń Windows, zasobnik, skróty globalne,
powiadomienia systemowe, autostart, program przy kursorze i przybornik krawędzi. Rdzeń: `https://too.danaco-group.pl`.

| Element | Gdzie |
|---|---|
| wejście okna głównego (składa klienta webowego z platformą) | `src/main.ts`, `index.html` |
| tokeny wyglądu — **jeden plik do podmiany** | `src/appearance/tokens.css` (kopia `apps/web/src/styles/too.css`), `tools/sync-tokens.sh` |
| belka okna bez ramy (przeciąganie, minimalizuj / maksymalizuj / zamknij do zasobnika) | `src/platform/window.ts`, `src/appearance/window.css` |
| podpis Ed25519 przez Rust (podmiana `apps/web/src/core/signature.ts`) | `src/platform/signature.ts`, `src-tauri/src/signature.rs` (`allowed_text`) |
| magazyn tożsamości (zamiast IndexedDB) | `src/platform/storage.ts`, `src-tauri/src/key.rs` |
| rejestracja jako `windows` (poziom `full`), ekran logowania komputera | `src/platform/client.ts`, `src/platform/screen-pairing.ts` |
| HTTP do rdzenia przez Rust (plugin `http`, zakres tylko `too.danaco-group.pl`, strumień SSE) | `src/platform/native.ts`, `src-tauri/capabilities/core-http.json` |
| zasobnik, skróty, autostart, powiadomienia, program, przybornik | `src-tauri/src/lib.rs`, `src/assistant.ts`, `src/toolbox.ts` |

Podmianę dwóch modułów klienta webowego (podpis, ekran parowania) robi plugin `substitution-modules-web` w `vite.config.ts`
— wyłącznie dla importów z `apps/web/src`, więc kod `apps/web` zostaje nietknięty i zmiany z gałęzi klienta webowego
przechodzą do aplikacji same (komponenty `kit.css` i układ `application.css` są importowane wprost z `apps/web`).

## Logowanie i klucz

Logowanie = parowanie kodem jednorazowym (10 znaków, 10 minut) wystawionym przez Danaco Official
(`python -m danaco_too.admin pair` na serwerze rdzenia albo z innego sparowanego urządzenia). Rust tworzy klucz Ed25519 i
zapisuje go razem z `deviceId`, nazwą i poziomem jako jedno poświadczenie ogólne **„Danaco Too/urzadzenie”** w Menedżerze
poświadczeń Windows (`CredWriteW`, trwałość lokalna, tylko konto użytkownika). Klucz prywatny nie trafia do JavaScriptu:
interfejs dostaje uchwyt, a podpis wykonuje polecenie `sign_text`, które przyjmuje wyłącznie teksty protokołu
(`DANACO-TOO-V1` żądanie, `DANACO-TOO-WS-V1` wyzwanie, `DANACO-TOO-CONFIRM-V1` potwierdzenie). Ustawienia > Urządzenia >
„Usuń” kasuje poświadczenie (wylogowanie lokalne); odwołanie po stronie rdzenia: `admin revoke`.

## Kanał zdarzeń

Najpierw WebSocket `wss://too.danaco-group.pl/ws` (podpisane wyzwanie), a gdy gniazdo nie dochodzi do gotowości — SSE
`GET /api/events` przez plugin `http` (strumień czytany fragmentami). Ta sama logika co w kliencie webowym.
Stan 14.10.2026: Caddy produkcji nie przekazuje jeszcze `/ws` do rdzenia (odpowiada stroną SPA, kod 200), więc aplikacja
pracuje na SSE; po dodaniu bloku `handle /ws*` (README klienta webowego) przejdzie na WebSocket bez zmian w kodzie.
Program przy kursorze ma własny klient WS; gdy strumień nie dochodzi, odczytuje gotową odpowiedź z historii rozmowy
(co 1,5 s, najwyżej 90 s).

## Natywne

- Zasobnik: lewy klik otwiera okno; menu: Otwórz okno, Nowa rozmowa, Program, Przybornik, **Uruchamiaj przy logowaniu**
  (wartość „Danaco Too” w `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`: `"…\danaco-too-windows.exe" --hidden` —
  start w zasobniku, tylko bieżący użytkownik), Wstrzymaj skróty globalne, Ustawienia, Wyłącz awaryjnie.
- Skróty: **Ctrl+Alt+Spacja** — pokaż / schowaj okno; **Ctrl+Spacja** — program przy kursorze z zaznaczonym tekstem;
  **Ctrl+Alt+M** — rozmowa głosowa (program od razu słucha); **Ctrl+Alt+P** — przybornik krawędzi (włącz / wysuń / schowaj).
- Rozmowa głosowa (`src/lib/voice.ts`, nagrywarka wspólna z rozszerzeniem): nagranie WebM/Opus w WebView2 (zgoda WebView2 na
  mikrofon udzielana w Rust wyłącznie stronom aplikacji `tauri.localhost`; ustawienia prywatności Windows obowiązują), koniec
  wypowiedzi po ciszy, rozpoznanie `POST /api/voice/recognize` (polecenie `core_voice_recognize`, podpis nad bajtami nagrania),
  odpowiedź w programie i odczyt `POST /api/voice/synthesize`; zaznaczony tekst trafia do polecenia jako dane.
- Przybornik krawędzi (`src-tauri/src/toolbox.rs`, `src/toolbox.ts`): uchwyt 6 px przy krawędzi, wysuwany z animacją
  po najechaniu kursorem albo skrótem, chowany po odejściu kursora; ustawienia: krawędź (lewa, prawa, górna, dolna),
  monitor, „Rezerwuj miejsce przy krawędzi” — AppBar przez `SHAppBarMessage` (obszar roboczy zmniejszony, pasek zawsze
  wysunięty). Ustawienia w `settings.json` (`toolbox`).
- Windows Hello (`key.rs`, `WindowsConsent`): utworzenie i usunięcie klucza urządzenia wymagają potwierdzenia
  `UserConsentVerifier` (dialog przypięty do okna aplikacji); bez skonfigurowanego Hello — systemowe okno Tak/Nie z jawnym
  komunikatem, że Hello jest niedostępne. Sposób potwierdzenia w `device_status.consent` i w dzienniku.
- Pierwsze uruchomienie (ekran parowania): opcjonalnie autostart i przybornik krawędzi, stosowane po udanym parowaniu.
- Zamknięcie okna chowa je do zasobnika; druga instancja przywołuje okno (single-instance).
- Powiadomienia systemowe: koniec odpowiedzi modelu, gdy okno jest w tle, oraz `notify.created` z rdzenia.
- Zegar: przy starcie i co 10 minut aplikacja porównuje czas z nagłówkiem `Date` rdzenia i poprawia znaczniki czasu
  podpisów (rdzeń odrzuca żądania spoza okna czasu; zegar Windows bywa przesunięty o strefę).
- Okno główne mieści się w obszarze roboczym monitora (bez paska zadań).
- Dziennik techniczny (bez treści rozmów i kluczy): `%LOCALAPPDATA%\pl.danaco.too.windows\logs\too.log`.

## Budowa i testy

```bash
pnpm install                                     # w korzeniu monorepo
pnpm --filter @danaco-too/windows run test       # vitest (platforma, program, WS)
pnpm --filter @danaco-too/windows run build      # tsc + vite → dist/ (okno główne, program, przybornik)
cargo test -p danaco-too-windows                 # testy Rust (host Linux; Menedżer poświadczeń tylko na Windows)
# instalatory wydania na danaco-nexus: NSIS krzyżowo, MSI w maszynie strefy `windows` (opis: docs/runbooks/release.md)
tools/release/build-windows.sh                   # → artifacts/release/<wersja>/Danaco-Too_<wersja>_x64-setup.exe
tools/release/build-windows-msi.sh               # → artifacts/release/<wersja>/Danaco-Too_<wersja>_x64_pl-PL.msi
```

Instalator NSIS instaluje dla bieżącego użytkownika (bez UAC), MSI — dla komputera. Kompilacje są niepodpisane (Authenticode nie jest wykonywany).

## Instalator (`src-tauri/installer`)

Jeden instalator NSIS niesie aplikację (okno główne to klient webowy), program przy kursorze i przybornik krawędzi. Rozszerzenie przeglądarki instaluje się osobno z paczki na stronie pobierania.

| Plik | Rola |
|---|---|
| `tauri.conf.json` | `bundle.resources` dołącza `installer/hooks.nsh` i `installer/native-host.json` do zasobów instalatora (`$INSTDIR\resources\installer\…`); `bundle.windows.nsis.installerHooks` wskazuje `installer/hooks.nsh` |
| `installer/hooks.nsh` | po instalacji rejestruje natywny host wiadomości (`NativeMessagingHosts`) dla Chrome i Edge, przy deinstalacji go usuwa; w obu przypadkach kasuje wpis `ExtensionInstallForcelist` z niewypełnionym identyfikatorem rozszerzenia, który zapisywały wersje 0.1.x |
| `installer/native-host.json` | szablon manifestu natywnego hosta (`type: stdio`) |

Uzupełnienia wymagane przy budowie, poza repozytorium:

1. Ustalić identyfikator rozszerzenia (stały klucz pakujący `apps/extension`) i podstawić wartości w `native-host.json` (`path` wskazuje zainstalowany `Danaco Too.exe`, `allowed_origins` ma postać `chrome-extension://<ID>/`).
2. Natywny host: aplikacja uruchamiana z flagą rozmowy stdio ma pośredniczyć między rozszerzeniem a rdzeniem i podpisywać żądania kluczem urządzenia z Menedżera poświadczeń; obsługa trybu hosta po stronie Rust nie jest jeszcze zaimplementowana.

Dystrybucja rozszerzenia poza sklepem odbywa się przez zasady przeglądarki (`ExtensionInstallForcelist`). Instalacja działa w trybie bieżącego użytkownika, więc klucze trafiają pod `HKCU\Software\Policies\…` i nie wymagają uprawnień administratora.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
