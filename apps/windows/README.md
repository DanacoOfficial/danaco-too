# apps/windows — Danaco Too na Windows (Tauri 2)

Okno główne to **klient webowy `apps/web`** (te same ekrany: rozmowa ze strumieniem, kontekst, decyzje, wiadomości, pamięć,
dziennik, historia, aplikacje, ustawienia z dostępami) uruchomiony w WebView2. Warstwa natywna (`src-tauri/`, Rust) daje
to, czego przeglądarka nie ma: tożsamość urządzenia w Menedżerze poświadczeń Windows, zasobnik, skróty globalne,
powiadomienia systemowe, autostart, pomocnik przy kursorze i przybornik krawędzi. Rdzeń: `https://too.danaco-group.pl`.

| Element | Gdzie |
|---|---|
| wejście okna głównego (składa klienta webowego z platformą) | `src/main.ts`, `index.html` |
| tokeny wyglądu — **jeden plik do podmiany** | `src/wyglad/tokeny.css` (kopia `apps/web/src/styles/too.css`), `tools/podmien-tokeny.sh` |
| belka okna bez ramy (przeciąganie, minimalizuj / maksymalizuj / zamknij do zasobnika) | `src/platforma/okno.ts`, `src/wyglad/okno.css` |
| podpis Ed25519 przez Rust (podmiana `apps/web/src/core/podpis.ts`) | `src/platforma/podpis.ts`, `src-tauri/src/podpis.rs` (`dozwolony_tekst`) |
| magazyn tożsamości (zamiast IndexedDB) | `src/platforma/magazyn.ts`, `src-tauri/src/klucz.rs` |
| rejestracja jako `windows` (poziom `full`), ekran logowania komputera | `src/platforma/klient.ts`, `src/platforma/ekran-parowanie.ts` |
| HTTP do rdzenia przez Rust (plugin `http`, zakres tylko `too.danaco-group.pl`, strumień SSE) | `src/platforma/natywny.ts`, `src-tauri/capabilities/rdzen-http.json` |
| zasobnik, skróty, autostart, powiadomienia, pomocnik, przybornik | `src-tauri/src/lib.rs`, `src/pomocnik.ts`, `src/przybornik.ts` |

Podmianę dwóch modułów klienta webowego (podpis, ekran parowania) robi wtyczka `podmiana-modulow-web` w `vite.config.ts`
— wyłącznie dla importów z `apps/web/src`, więc kod `apps/web` zostaje nietknięty i zmiany z gałęzi klienta webowego
przechodzą do aplikacji same (komponenty `zestaw.css` i układ `aplikacja.css` są importowane wprost z `apps/web`).

## Logowanie i klucz

Logowanie = parowanie kodem jednorazowym (10 znaków, 10 minut) wystawionym przez Danaco Official
(`python -m danaco_too.admin pair` na serwerze rdzenia albo z innego sparowanego urządzenia). Rust tworzy klucz Ed25519 i
zapisuje go razem z `deviceId`, nazwą i poziomem jako jedno poświadczenie ogólne **„Danaco Too/urzadzenie”** w Menedżerze
poświadczeń Windows (`CredWriteW`, trwałość lokalna, tylko konto użytkownika). Klucz prywatny nie trafia do JavaScriptu:
interfejs dostaje uchwyt, a podpis wykonuje polecenie `podpisz_tekst`, które przyjmuje wyłącznie teksty protokołu
(`DANACO-TOO-V1` żądanie, `DANACO-TOO-WS-V1` wyzwanie, `DANACO-TOO-CONFIRM-V1` potwierdzenie). Ustawienia → Urządzenia →
„Usuń” kasuje poświadczenie (wylogowanie lokalne); odwołanie po stronie rdzenia: `admin revoke`.

## Kanał zdarzeń

Najpierw WebSocket `wss://too.danaco-group.pl/ws` (podpisane wyzwanie), a gdy gniazdo nie dochodzi do gotowości — SSE
`GET /api/zdarzenia` przez plugin `http` (strumień czytany fragmentami). Ta sama logika co w kliencie webowym.
Stan 14.10.2026: Caddy produkcji nie przekazuje jeszcze `/ws` do rdzenia (odpowiada stroną SPA, kod 200), więc aplikacja
pracuje na SSE; po dodaniu bloku `handle /ws*` (README klienta webowego) przejdzie na WebSocket bez zmian w kodzie.
Pomocnik przy kursorze ma własny klient WS; gdy strumień nie dochodzi, odczytuje gotową odpowiedź z historii rozmowy
(co 1,5 s, najwyżej 90 s).

## Natywne

- Zasobnik: lewy klik otwiera okno; menu: Otwórz okno, Nowa rozmowa, Pomocnik, Przybornik, **Uruchamiaj przy logowaniu**
  (wartość „Danaco Too” w `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`: `"…\danaco-too-windows.exe" --ukryty` —
  start w zasobniku, tylko bieżący użytkownik), Wstrzymaj skróty globalne, Ustawienia, Wyłącz awaryjnie.
- Skróty: **Ctrl+Alt+Spacja** — pokaż / schowaj okno; **Ctrl+Spacja** — pomocnik przy kursorze z zaznaczonym tekstem.
- Zamknięcie okna chowa je do zasobnika; druga instancja przywołuje okno (single-instance).
- Powiadomienia systemowe: koniec odpowiedzi modelu, gdy okno jest w tle, oraz `notify.created` z rdzenia.
- Zegar: przy starcie i co 10 minut aplikacja porównuje czas z nagłówkiem `Date` rdzenia i poprawia znaczniki czasu
  podpisów (rdzeń odrzuca żądania spoza okna czasu; zegar Windows bywa przesunięty o strefę).
- Okno główne mieści się w obszarze roboczym monitora (bez paska zadań).
- Dziennik techniczny (bez treści rozmów i kluczy): `%LOCALAPPDATA%\pl.danaco.too.windows\logs\too.log`.

## Budowa i testy

```bash
pnpm install                                     # w korzeniu monorepo
pnpm --filter @danaco-too/windows run test       # vitest (platforma, pomocnik, WS)
pnpm --filter @danaco-too/windows run build      # tsc + vite → dist/ (okno główne, pomocnik, przybornik)
cargo test -p danaco-too-windows                 # testy Rust (host Linux; Menedżer poświadczeń tylko na Windows)
# instalatory na maszynie `windows` nexusa (dist/ zbudowany wcześniej; przesłać Cargo.toml, Cargo.lock, apps/windows/{dist,src-tauri}):
cargo tauri build --target x86_64-pc-windows-msvc   # → target\x86_64-pc-windows-msvc\release\bundle\{nsis,msi}
```

Instalator NSIS instaluje dla bieżącego użytkownika (bez UAC), MSI — dla komputera. Kompilacje niepodpisane (decyzja 11:
podpis w C8).
