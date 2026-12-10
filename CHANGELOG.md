<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           CHANGELOG.md -->
<!-- Responsibility:   Documents CHANGELOG.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Historia zmian

Format według Keep a Changelog; wersje według Semantic Versioning. Wydania serwera i witryny są identyfikowane
nazwą wydania (`<RRRRMMDD-GGMMSS>-<commit>`, `danaco-release status`), klienci numerem wersji.

## Niewydane
### Dodane
- Kontrakt 0.6.0: wiadomość `mail.summary` i typ `MailSummary` (zmiana addytywna). Rdzeń streszcza wątek poczty na żądanie (`POST /api/mail/{id}/summary`, akcja audytowana `mail.summary`, poziom `read`): treść wątku pobiera z JMAP i przekazuje modelowi wyłącznie jako dane zewnętrzne (`<dane-zewnetrzne>`, limit 3000 znaków); bez modelu albo po odmowie zwraca początek wiadomości (`source: snippet`). Streszczenie niczego nie zmienia w skrzynce.
- Klient web: przycisk „Streść wątek” w widoku wiadomości z kartą streszczenia.
- Wydanie Windows obejmuje instalator MSI dla całego komputera (`Danaco-Too_<wersja>_x64_pl-PL.msi`, instalacja zarządzana i cicha `msiexec /i … /qn`). `tools/release/build-windows-msi.sh` buduje go w maszynie strefy `windows` (WiX działa tylko na Windows) i pobiera sam plik; klucze podpisu zostają na danaco-nexus, a podpis minisign dodaje `publish.sh`. Strony pobierania pokazują odnośnik do MSI, gdy plik jest w `latest.json`.
- Rozszerzenie (ADR-0003): na stronie wyników wyszukiwarki (Google, Bing, DuckDuckGo, Brave, Startpage, Ecosia) karta zgody proponuje dołączenie samych wyników (do 8, bez reklam, z limitami długości) i pytanie podsumowujące; po odpowiedzi skrypt treści rysuje kartę podsumowania obok wyników w zamkniętym shadow DOM. Panel ma widok „Poczta” z listą wiadomości, filtrem nieprzeczytanych i streszczeniem wątku na żądanie.
- Scenariusz odbioru podsumowań działa automatycznie przez adapter rozszerzenia (`tests/e2e/extension_adapter.py`, scenariusz Playwright `acceptance.spec.mjs`): zgoda obejmuje same wyniki bez reklamy, polecenie z opisu wyniku trafia do rdzenia tylko jako dane, strona po podsumowaniu jest nietknięta, karta podsumowania pojawia się w zamkniętym shadow DOM w najwyżej 5 s, a streszczenie wiadomości nie tworzy szkicu. `tools/ladder.sh release` z `DANACO_TOO_LADDER_EXTENSION=1` uruchamia ten scenariusz po zestawie Playwright.
- Audyt dostępności klienta web (`apps/web/tests/e2e/a11y.cjs`, axe-core, tagi WCAG 2.0 A/AA, 2.1 A/AA i 2.2 AA): 9 ekranów, okno szerokie (1360×820) i wąskie (390×844), motyw jasny i ciemny, razem 40 widoków. Naruszenie WCAG przerywa krok 12 drabiny wydania (`tools/ladder.sh release`), uwagi dobrych praktyk są wypisywane; wynik zapisuje `a11y.json`.
- Regresja wizualna klienta web (`apps/web/tests/e2e/visual.cjs`): 20 zrzutów (parowanie i 9 ekranów, układ szeroki jasny i wąski ciemny) porównywanych piksel po pikselu ze wzorcami w `apps/web/tests/e2e/baseline/`; krok 12 `tools/ladder.sh release` kończy się błędem, gdy widok różni się o więcej niż 0,3 % pikseli.
- Test aktualizacji Androida (`tools/release/test-update-android.sh`): poprzednia wersja (budowana w osobnym worktree z numerem wersji pomniejszonym o jeden, podpisana kluczem wydania) jest instalowana w emulatorze strefy android, oznaczana plikiem w katalogu danych, po czym wydanie bieżące jest instalowane nad nią (`adb install -r`). Test zalicza się, gdy certyfikaty są zgodne, `versionName` i `versionCode` wzrosły, plik w katalogu danych przetrwał, aplikacja startuje, a logcat nie zawiera awarii.
- Test aktualizacji Windows (`tools/release/test-update-windows.sh`, kontrole w `tools/release/windows-update-check.ps1`): dla instalatorów NSIS i MSI buduje poprzednią wersję w osobnym worktree, w czystej maszynie strefy windows instaluje ją (`/S`, `msiexec /qn`), zapisuje plik w katalogu danych aplikacji, instaluje wydanie bieżące nad nią i sprawdza wersję w rejestrze, pojedynczy wpis programu, zachowanie danych i start aplikacji po 8 s.
### Naprawione
- Audyt dostępności ustawia motyw kluczem `too-theme` w localStorage; wcześniej przebiegi „jasne” używały domyślnego motywu ciemnego, bo klient nie czyta `prefers-color-scheme` przy wyborze `dark`. Po poprawce motyw jasny też ma 0 naruszeń WCAG.
- Klient web: zakładki ekranu decyzji (`role="tab"`) nie niosą już niedozwolonego `aria-pressed` (stan wyznacza `aria-selected`; styl zakładek obejmuje oba atrybuty), co usuwa krytyczne naruszenie `aria-allowed-attr`.
- Klient web: tytuł każdego ekranu jest nagłówkiem `h1` (wcześniej `h2`, brak `h1`), a karty ekranu parowania mają poziom `h2`, więc kolejność nagłówków ekranu parowania jest poprawna.
- Rozszerzenie rozpoznaje Google tylko pod domenami Google (`google.com`, `google.<kraj>`, `google.co.<kraj>`, `google.com.<kraj>`); host w rodzaju `google.pl.obcy.example` nie jest stroną wyników.
- Plakietki stanu znów mają kolor i kształt: rozszerzenie generowało klasę `plakietka` zamiast `badge`, a klient web modyfikator `too-plakietka--*` zamiast `too-badge--*` (pozostałość zmiany nazw klas).
- Budżety rozmiaru (`tests/performance/size_budgets.sh`) liczą do limitu ZIP rozszerzenia tylko paczki rozszerzenia; wcześniej paczka klienta webowego `danaco-too-web-<wersja>.zip` przekraczała ten limit i przerywała `ladder release`. Instalator wydania `Danaco-Too_<wersja>_x64-setup.exe` podlega teraz budżetowi NSIS.
- Skaner SEC12 (`tests/security/test_sec_artifacts.py`) nie zgłasza etykiet interfejsu ze słowem „sudo” („Działa: sudo bez hasła.”, „Hasło sudo jest nieprawidłowe.”) w zbudowanych paczkach i artefaktach (APK, NSIS, ZIP): wzorzec polecenia pomija połączenia słów odczytane z `contracts/schemas/text-pl.json`, a polecenie w rodzaju „sudo systemctl” jest nadal wykrywane. `sec_allowed.txt` przyjmuje też wyjątki ograniczone do jednego wzorca (`glob :: nazwa wzorca`). Wcześniej `ladder release` przerywał się na tych etykietach.
- SEC11: domyślny katalog reguł Semgrep wskazuje `/danaco-nexus/danaco-programs/security/semgrep/reguly` (katalog programów zmienił nazwę z `bezpieczenstwo`); wcześniej skan kodu nie wykonywał się, a `ladder release` kończył się błędem braku narzędzia. Pierwszy skan zgłosił cztery trafienia; trzy (uruchamianie procesu bez powłoki w `privilege_broker.py`, narzędzie wydania `rsign-password.py`, `ws://` Androida tylko dla adresów lokalnych w kompilacji debug) mają wyjątki z uzasadnieniem w `sec11-exceptions.txt`.
- Rdzeń: odpowiedź CalDAV z deklaracją `DOCTYPE` albo `ENTITY` jest odrzucana przed parsowaniem (`parse_multistatus`), co wyklucza encje zewnętrzne i rozwijanie encji w XML z serwera kalendarza.
- Test wydajności rdzenia (`tests/performance/core_benchmark.py`) czyta opcje `--target-events` i `--only-report` pod właściwymi nazwami, a `tools/server_probe.py` odczytuje klucz prywatny klienta z pola `signer`; wcześniej pomiar kończył się błędem `AttributeError` przed startem obciążenia.
- Rdzeń utrzymuje 1000 zdarzeń na sekundę dla 20 klientów WebSocket bez zamykania gniazd: pętla wysyłki pobiera zaległe zdarzenia bez tworzenia zadania na każdą kopertę, a koperta rozsyłana do wielu gniazd jest serializowana do JSON raz. Wcześniej po około 105 s obciążenia kolejki subskrybentów przepełniały się i rdzeń zamykał wszystkie gniazda kodem 4408 (około 12% zdarzeń nie docierało).
- Rdzeń nie zapisuje wpisu `ERROR` z wyjątkiem przy zwykłym rozłączeniu klienta WebSocket: zamknięcie gniazda już zamkniętego przez klienta (`WebSocketDisconnect`) jest końcem sesji. Wcześniej każde rozłączenie dawało jeden wpis „błąd gniazda WebSocket”, co zaśmiecało dziennik produkcyjny. Test wydajności traktuje teraz każdy wpis `ERROR` w dzienniku rdzenia jako niespełniony cel.
- `ladder release` z `DANACO_TOO_LADDER_EXTENSION=1` uruchamia Chromium z katalogiem tymczasowym konta: w katalogu roboczym drabiny ścieżka gniazda `SingletonSocket` przekraczała 107 znaków i przeglądarka kończyła się błędem „Socket path too long”. Scenariusze Playwright rozszerzenia usuwają swoje profile przeglądarki po zakończeniu.
- Android: test `test_device_start_time_trend` mierzy na emulatorze start zimny i ciepły jako trend; pomiar odbiorczy `start_android.sh` w `ladder release` uruchamia się tylko przy telefonie widocznym dla `adb`, a bez niego krok jest jawnie pominięty. Wcześniej skrypt bez urządzenia kończył się kodem 0 i drabina raportowała start aplikacji jako sprawdzony.
- Rozszerzenie: test E2E otwiera bazę IndexedDB w bieżącej wersji (po migracji z Etapu 1 jest to wersja 2); wcześniej scenariusz logowania kończył się błędem `VersionError`.
### Bezpieczeństwo
- Rejestracja urządzeń: po przekroczeniu limitu nieudanych kodów parowania rdzeń nadal przyjmuje rejestrację z ważnym, nieużytym kodem. Wcześniej 10 błędnych prób dowolnego anonimowego klienta blokowało na 10 minut każdą rejestrację, także z poprawnym kodem. Zgadywanie kodu pozostaje zablokowane (odpowiedź `E_RATE_LIMITED` bez zużycia nonce).
- Uwierzytelnienie: nieudane podpisy są liczone osobno dla każdego deklarowanego urządzenia (nowa opcja `DANACO_TOO_AUTHENTICATION_FAILURES_PER_MIN`, domyślnie 30 na minutę); po przekroczeniu limitu odpowiedź to `429 E_RATE_LIMITED`. Poprawnie podpisane żądania prawdziwego urządzenia przechodzą także w czasie blokady, a żądanie bez nagłówka `X-Too-Device` zawsze dostaje 401. Test wydajności traktuje niespełnione sprawdzenia k6 (health 200, bez podpisu 401) jako niespełniony cel.
- `POST /api/commands` i kanał WebSocket odrzucają kopertę, której `id` nie jest UUID albo której `timestamp` nie ma postaci RFC 3339 ze strefą czasu (400 `E_BAD_REQUEST`); wcześniej dowolny napis trafiał do bazy jako klucz idempotencji.
- Niesparowany surogat Unicode (`\ud800`) w ciele JSON daje 400 `E_BAD_REQUEST` zamiast 500; kanał WebSocket traktuje taką kopertę jako błędną.
- Identyfikator zadania, wpisu audytu albo agenta spoza zakresu `bigint` daje 404 zamiast 500.
- Redakcja audytu traktuje pola `draft`, `reply`, `subject`, `snippet`, `query` i `q` jako treść, a maskowanie sekretów rozpoznaje klucze Stripe, tokeny Slack, klucze Google API, tokeny JWT i hasła w adresach URL (nazwa konta i host zostają).
- Kontrola wyjścia modelu w trybie treści (`policy.check_model_output`) używa listy dozwolonych pól i dozwolonych zadań (`classify`, `summarize`, `draft`); warianty nazw w rodzaju `toolUse`, `tool-use`, `functionCall`, `exec` i `shell` są odrzucane. Test bezpieczeństwa sprawdza też wywołania w podkatalogu `integrations`.

## Klienci 0.1.5 — kandydat wydania, 2026-12-10
- Wersja 0.1.5 (kod wersji 6) we wszystkich składnikach. Klienci 0.1.5 łączą się z rdzeniem po zmianie tras API na angielskie (klienci 0.1.4 wywołują dawne trasy, np. `/api/zdrowie`, które rdzeń od wydania z 5.12 zwraca jako 404) i przenoszą dane zapisane przez 0.1.4.
- `/api/health` podaje skrót commita wydania także bez `DANACO_TOO_SHA` i bez repozytorium git: rdzeń odczytuje go z nazwy katalogu wydania `danaco-release` (`<RRRRMMDD-GGMMSS>-<commit>`); wcześniej produkcja zgłaszała `"sha": "unknown"`.
- Strony `/pobierz/` ukrywają odnośnik do pliku, którego nie ma w bieżącym `latest.json` (wydanie 0.1.5 nie zawiera instalatora MSI, budowanego tylko na Windows); wcześniej przycisk zostawałby przy pliku poprzedniej wersji.
- `tools/release/version.sh set` zmienia w plikach JSON tylko wiersz pola `version`, więc formatowanie `tauri.conf.json` zostaje bez zmian.
### Naprawione
- Aplikacja Android kompiluje się: gałęzie `OutState.SENDING` (stan „Wysyłanie…”, bez raportu do rdzenia, bo na łączu to nadal `scheduled`) i `CoreEvent.ActionRequest` w `DeviceCoordinator.kt`, `ChatState.kt` i `SmsQueueScreen.kt`. Testy jednostkowe aplikacji (114) i lint przechodzą: poprawione wywołanie `ActionLog`, oczekiwane kanały powiadomień (`important`, `info`), uruchamianie wykonawcy w `backgroundScope` (`runCurrent`), jawne sprawdzenie zgody na powiadomienia w `AssistantSystem.kt`.
- Klient web: ikony znów się wyświetlają (`icon()` generuje atrybuty `name`/`small`, które czyta element `too-icon`). Kolizja nazw po tłumaczeniu rozdzielona: dymek rozmowy `.too-message`, ramka komunikatu `.too-notice` (web, ekran parowania Windows, makiety); wiersz listy `.app-list-row` oddzielony od układu `.app-row`; tabela dziennika w karcie `too-card`; `too-icon-background--*` w powiadomieniu. Na telefonie podpowiedzi rozmowy są jednym przewijanym wierszem i nie zasłaniają wiadomości.
- Rozszerzenie: działania modelu w stronie (klik, wypełnienie, odczyt) nie kończą się `ReferenceError` (funkcja `activeTabId` w `browser-adapter.ts` nie jest przesłaniana przez zmienną `tabId`). Komunikaty mają klasę `.notice`, dymki rozmowy `.message`. Testy E2E opisują uprawnienia poziomu full z ADR-15 (`tabs`, `notifications`, stały skrypt treści) i tekst „zaznaczenie”.
- Strony `/pobierz/` i ekran „Aplikacje” czytają także manifest `latest.json` sprzed zmiany nazw pól (`wersja`, `pliki`, `nazwa`, `plik`, `rozmiar`), więc wersja, rozmiary i sumy SHA-256 są widoczne przed pierwszą pełną publikacją.
- Aktualizacja z wersji 0.1.4 zachowuje parowanie i ustawienia mimo zmiany nazw magazynów. Android przenosi pliki `tozsamosc`, `ustawienia`, `sesja` i `asystent` (nakładka, strona, położenie, kreator) oraz klucz Keystore `danaco-too-ziarno-urzadzenia` do bieżących nazw (`LegacyStorageMigration.kt`); gdy klucza nie da się odczytać, telefon zachowuje adres serwera i prosi o ponowne parowanie. Windows przenosi poświadczenie `Danaco Too/urzadzenie` i plik `ustawienia.json` (aliasy pól `klucz`, `nazwa`, `poziom`, `utworzono`, `przybornik`). Web i rozszerzenie otwierają bazę IndexedDB w wersji 2, która przenosi tożsamość z magazynu `tozsamosc` do `identity`; przedtem przeglądarka z bazą wersji 0.1.4 kończyła każdy odczyt tożsamości błędem `NotFoundError`. Preferencje (motyw, rozmiar tekstu, ograniczenie ruchu, ostatnia rozmowa) przechodzą pod bieżące klucze `localStorage` i `chrome.storage.local`.
- Uwaga przy aktualizacji Androida z 0.1.4: usługi asystenta noszą nowe nazwy klas (`pl.danaco.too.assistant.*`), więc kafelek szybkich ustawień Too trzeba dodać ponownie, a na ekranie „Asystent” warto sprawdzić, czy Too nadal jest domyślnym asystentem (rola `ROLE_ASSISTANT` należy do pakietu i zwykle zostaje).
- `tools/ladder.sh full` uruchamia E2E klienta webowego (`apps/web/tests/e2e/e2e.cjs`, krok 6c), w tym krok aktualizacji bazy IndexedDB z wersji 0.1.4.
- Android: wiadomości wysłane bez sieci nie giną po zamknięciu aplikacji. Kolejka wysyłki (`TooSession`) jest zapisywana w SharedPreferences (`Outbox.kt`, JSON) i opróżniana po powrocie połączenia. Wiadomości napisane offline w nowej rozmowie dostają wspólny szkic i trafiają do jednej nowo utworzonej rozmowy; wcześniej czekały na ręczne ponowienie, a po zabiciu procesu znikały.
- Scenariusze odbioru na urządzeniach działają automatycznie. Android (`tests/e2e/android_adapter.py`, emulator strefy `android`): rejestracja, rozmowa tekstowa, część telefonu w rozmowie na dwóch urządzeniach, odwołanie urządzenia i kolejka offline w trybie samolotowym. Windows (`tests/e2e/windows_adapter.py`, maszyna strefy `windows`, wariant testowy instalatora z `tests/e2e/windows/build-installer.sh`): program przy kursorze oraz autostart, zasobnik i przybornik. Scenariusze wymagające telefonu fizycznego, mikrofonu albo konsoli emulatora są pomijane z podanym powodem.

- Komentarze, docstringi i dokumenty spełniają `style_guard.py` bez naruszeń blokujących: pełne zdania z orzeczeniem, brak skrótów myślowych i strzałek, brak oznaczeń literowo-numerycznych scenariuszy i brak daty prac w polu `Version` nagłówków. Generator kontraktu oznacza pliki wygenerowane znacznikiem `@generated`. Zachowanie programu bez zmian.
- Sześć testów strumieni (`TestStreamCleanup`, `TestRevocationClosesStreams`) przechodzi: strumień SSE czytany jest z prawdziwego serwera uvicorn (`Environment.live_client`),
  bo `TestClient` Starlette nie zwraca odpowiedzi przed jej zakończeniem. Kod produktu bez zmian.
- `tools/ladder.sh` sam przygotowuje środowisko testów (`tools/test-environment.sh`, `build/test-venv`); poziom `full` wykonuje testy z bazą bez ręcznego `PYTHONPATH`,
  a brak `initdb` jest błędem. Limit czasu każdego testu: 60 s (pytest-timeout). Licznik testów Node w drabinie podaje liczbę zaliczonych.

### Naprawione
- Standard projektu 1.2.0 (`tools/standard`, test `tests/standard/test_migrations.py`): reguła `migrations.applied-changed` pilnuje, by zastosowana migracja nie zmieniła treści względem `origin/main` i ostatniego tagu; migracje, fixtures i pliki danych są domyślnie poza regułą nagłówków. Test sum `databases/migrations/checksums.tsv` zostaje.
- `tools/ladder.sh full` i `release` budują `apps/extension/dist` (`pnpm install --frozen-lockfile` i `node scripts/build.mjs`) przed testami jednostkowymi rozszerzenia, więc dwa testy paczki produkcyjnej nie są już pomijane.
  Budowa wykryła błąd w `apps/extension/src/panel.ts` (stała `attachment` przypisywana do samej siebie po przemianowaniu zmiennych: `Cannot assign to "attachment"`); naprawiony.
- `tools/ladder.sh full` i `release`: brak `gradle` albo Android SDK jest błędem z instrukcją, nie pominięciem. `DANACO_TOO_ANDROID_SDK` ma domyślną wartość `/danaco-nexus/danaco-programs/code/android/sdk` (`tools/config.sh`).
- `tools/check-freshness.sh` pomija katalogi `build/` (wynik `gradle test` w `packages/kotlin` zostawiał je obok wytworów generatora i `ladder.sh fast` w haku pre-push kończył się błędem po `ladder.sh full`).
- `tools/test-cluster.sh`: katalog gniazda klastra próbnego leży pod krótką ścieżką w `/tmp`, gdy katalog tymczasowy jest głęboki (limit 107 bajtów ścieżki gniazda Unix; `TMPDIR` konta serwera przekraczał go i klaster nie startował).
- Migracje `databases/migrations/*.sql` przywrócone bajt w bajt do treści z 80c82a4 (nagłówki producenta z 4d1c93f zmieniły sumy kontrolne zastosowanych migracji i zatrzymały wdrożenie).
  Katalog `databases/migrations/**` i `pnpm-lock.yaml` są w `header_exempt`; wykaz sum `databases/migrations/checksums.tsv` i test `test_migration_checksums.py`
  (drabina `fast`) pilnują niezmienności (`docs/runbooks/migrations.md`).

### Dodane
- Przepis wydań `deploy/release.conf` dla programu `danaco-release`: elementy `server` i `web`, staging
  (https://test-too.danaco-group.pl) i produkcja (https://too.danaco-group.pl), promocja bez przebudowy,
  natychmiastowe cofnięcie (`deploy/README.md`).
- Budowa witryny i klienta webowego `deploy/steps/build-web`.
- Migracje bazy etapu przy `preview` i `promote` elementu server (`deploy/steps/activate-server`).
- Pliki repozytorium: `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `.editorconfig`, `.gitattributes`.
- Kontrola PR i kolejki scalania `.github/workflows/pr-checks.yml`: analiza statyczna, testy, zależności, gitleaks,
  budowa elementów; szablony PR i zgłoszeń; hak `pre-push`; wzór zmiennych `.env.example`.

### Dodane (konfiguracja środowiska)
- Jedyny moduł czytający środowisko w każdym składniku: `services/core/src/danaco_too/config.py` (jawna lista `OPTIONS` z 110 opcjami, walidacja przy starcie,
  opcje wymagane przez worker), `tools/config.sh` i `tools/config.py` (skrypty i narzędzia), `deploy/steps/config.sh` (kroki wydania),
  `apps/extension/tests/e2e/environment.mjs` (testy E2E rozszerzenia). Stałe limity kontraktu: `services/core/src/danaco_too/constants.py` oraz
  `config.ts`, `config.mjs` i `config.rs` klientów. Opis wszystkich zmiennych: `.env.example`; wyjątki od schematu: `.github/verify-exceptions.tsv`.
- Testy modułów konfiguracji: `services/core/tests/test_config.py`, `tests/tools/test_tools_config.py`, `apps/extension/tests/unit/config.test.ts`.

### Dodane (standard projektu)
- Kontrola standardu projektu (warstwa 1) `tools/standard` z konfiguracją `.github/project-standard.json` (profil `wieloskladnikowy`, tryb `report`)
  i wyjątkami `.github/standard-exceptions.tsv`; testy `tests/standard`; wywołania w hakach `pre-commit` (`--staged`) i `pre-push` (`--full`).
- Nagłówki producenta i stopki w plikach źródłowych, skryptach i dokumentach (`tools/standard/add-headers.py`).

### Usunięte
- Kontrola PR `.github/workflows/pr-checks.yml` i `.github/dependabot.yml` (decyzja Danaco Official: kontrole uruchamiają hooki lokalne,
  Dependabot jest wyłączony).

### Zmienione
- `tools/ladder.sh`: krok 3b wykonuje `tsc --noEmit` rozszerzenia, a krok 6b (`full`, `release`) buduje i testuje aplikację Android (`gradle assembleDebug testDebugUnitTest lintDebug`).
- `tools/release/version.sh` obejmuje także `apps/web/package.json`, rdzeń i workera (`pyproject.toml`, `__version__`); cały produkt ma jeden numer wydania (schemat 0.1.1–0.1.10, potem 0.2.1). Rdzeń i worker wracają z `0.2.0` do bieżącego numeru produktu `0.1.4`. Pliki z właściwym numerem nie są przepisywane.
- `CONTRIBUTING.md` opisuje bieżące ustawienia GitHub organizacji: Dependabot (alerty i aktualizacje zabezpieczeń), skanowanie sekretów
  z push protection i prywatne zgłaszanie podatności z konfiguracji bezpieczeństwa „Danaco — repozytoria publiczne”; GitHub Actions i CodeQL wyłączone.
- Zmienne środowiska narzędzi i testów mają schemat `DANACO_TOO_<NAZWA>` bez aliasów (`LADDER_*`, `SCANS_REQUIRED`, `SEMGREP_RULES`, `PG_BIN`, `PYTHON_BASE`,
  `PYTHON_VERSION`, `ADB`, `ANDROID_HOME`, `DANACO_HOOK_FULL`, `TOO_*_PORT`, `FIREFOX_BIN`); zmienne systemowe i `DANACO_PROJECT_DIR` są wyjątkami.
- Wartości domyślne ścieżek, adresów, kont, limitów i czasów rdzenia leżą w `config.py` (opcje) albo `constants.py` (stałe kontraktu); `integrations/settings.py`
  buduje ustawienia z `Config`. `tools/embedding-server.py` wymaga `--host` i `--port`.
- `tools/ladder.sh` wykonuje wszystkie kroki w prywatnym katalogu `TMPDIR` usuwanym przy zakończeniu (po przebiegu w katalogu tymczasowym nic nie zostaje).
- Konfiguracja `pytest.ini` i `ruff.toml` przeniesiona do `pyproject.toml` w korzeniu (korzeń repozytorium zawiera tylko wpisy ze wzorca profilu).
- Instalatory klientów publikuje `tools/release/publish.sh` do katalogu `data/production/web/downloads` projektu
  (adres bez zmian: https://too.danaco-group.pl/releases/).
- Skrypty budowy i aktywacji leżą w `deploy/steps/`; `activate-server` czyta dane etapu z `data/<etap>/server`.
- Hak `pre-commit` wykonuje analizę statyczną zmienionych plików i gitleaks na zindeksowanych zmianach.
- `Cargo.lock`: aktualizacje `cookie`, `rustls-webpki`, `url` i `webpki-roots` usuwają zgłoszenia cargo-audit;
  wyjątek dla `RUSTSEC-2026-0620` w `.cargo/audit.toml`.
- Nazwy techniczne w całym repozytorium są angielskie (pliki, katalogi, identyfikatory, klucze konfiguracji, zmienne
  środowiska, flagi, trasy, pola JSON, typy komunikatów, kody błędów, klasy i atrybuty `data-`, tokeny `--too-*`),
  bez aliasów starych nazw; komentarze, dokumentacja i teksty interfejsu pozostają po polsku. Zmienione nazwy
  zewnętrzne: zmienne `DANACO_TOO_*` (między innymi `GATE_FILE`, `ARTIFACTS`, `RELEASES_DIRECTORY`, `RELEASES_ADDRESS`,
  `UPDATE_KEY`, `UPDATE_PASSWORD`, `PUBLIC_KEY`, `SECRETS`, `RELEASE_RESULT`), parametr SSE `?mode=readout`, pola
  `latest.json` (`version`, `date`, `files`, `signingMethod`), flagi `publish.sh` (`--dry-run`, `--join`), trasa makiet
  `/mockups/`, plik stanu `model-accounts/rotation.json`. Pierwsze `publish.sh` po zmianie musi być pełne (bez `--join`).
- `design-tokens.json`: klucze skali odstępów `space-0` … `space-16` (wcześniej zdublowane).

### Usunięte
- `apps/web/tools/publish.sh` (kopia `dist/` wprost do katalogu witryny); zastępuje go element `web` programu
  `danaco-release`.
- `design/mockups/screenshots/` (zrzuty makiet i klienta; pochodne makiet HTML, odtwarzalne).

## Klienci 0.1.4 — 2026-10-14
- Wersja 0.1.4 (kod wersji 5) we wszystkich składnikach.

## Klienci 0.1.3 — 2026-10-14
- Strony pobierania i instalacji, paczka klienta web w wydaniach.

## Klienci 0.1.2 — 2026-10-14
- Aplikacja Windows (Tauri 2), wydanie testowe.

## Klienci 0.1.1 — 2026-10-14
- Rozszerzenie przeglądarki (Chromium i Firefox), teksty Dostępów w Androidzie; wydanie testowe.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
