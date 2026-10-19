# Audyt Danaco Too: plan naprawy

Stan wyjściowy: gałąź `danaco/happy-thompson-rem8n5`, commit bazowy `33d28d2`, drabina `fast` zielona (6/6).
Plan obejmuje **69 potwierdzonych ustaleń**. 60 z nich naprawia 5 rozłącznych pakietów prac (P1–P5), a 9 świadomie odkładamy (sekcja „Ustalenia odłożone”).

## Zasady wspólne dla wszystkich pakietów

- **Rozłączność plików.** Każdy plik (źródło, test, dokumentacja, wytwór) należy do co najwyżej jednego pakietu. Wykonawca zmienia wyłącznie pliki ze swojej listy, a nowe pliki tworzy tylko pod wskazanymi ścieżkami. Pliku spoza listy nie wolno ruszać, nawet przy drobnej poprawce: wtedy zapisuje się uwagę w opisie zmian.
- **Kontrakt.** Kontrakt zmienia **wyłącznie P1** (`contracts/contract.json` oraz pełna regeneracja `node contracts/generate/generate.mjs`). Wszystkie wytwory (`packages/typescript/contract`, `packages/kotlin/contract`, `packages/python/danaco_too_contract`, `apps/windows/src-tauri/src/contract.rs`) należą do P1. Pozostałe pakiety kontraktu nie zmieniają. Tokeny (`node tools/generate-tokens.mjs`) regeneruje wyłącznie P5.
- **Język.** Interfejs i dokumentacja po polsku, identyfikatory w stylu otaczającego kodu. Żadnych sekretów w repozytorium. Model tylko proponuje, a działania egzekwuje kod rdzenia.
- **Kryterium wspólne.** `PYTHON=/home/user/danaco-too/.venv/bin/python tools/ladder.sh fast` kończy się na zielono. Pytest uruchamiany poza drabiną wymaga `PYTHONDONTWRITEBYTECODE=1`, bo inaczej `check-freshness` zgłosi `__pycache__` (JAK-01). Testy TS uruchamia się przez `node --test` (Node 22).
- **Dostępność narzędzi w kontenerze.** Są: Node 22, pnpm, PostgreSQL 16, cargo i gradle. Brakuje Android SDK i bibliotek Windows/WebView (Tauri), a `apps/windows` nie ma zainstalowanego vitest.
- **Kolejność scalania.** Pakiety są niezależne plikowo. Zalecana kolejność scalania: P1 → P2 → P5 → P3 → P4. P1 zmienia kontrakt, a P5 dokłada testy TS do drabiny, więc P3 i P4 powinny przejść drabinę po rebase.

## Tabela ustaleń

| Id | Waga | Plik (główny) | Tytuł (skrót) | Pakiet |
|---|---|---|---|---|
| SEC-01 | wysoka | services/core/src/danaco_too/api.py | POST /api/kolejka przyjmuje exec.* bez zatwierdzenia i potwierdzenia | P1 |
| SEC-02 | wysoka | services/core/src/danaco_too/executor.py | Wstrzyknięcie opcji ssh przez pole `server` | P1 |
| SEC-03 | średnia | services/core/src/danaco_too/api.py | device.revoke / memory.delete_hard bez potwierdzenia | P1 |
| SEC-04 | średnia | apps/android/…/ui/too/AccessScreen.kt | Android: confirmation zwykłym kluczem, biometria tylko w UI | odłożone |
| SEC-05 | średnia | apps/windows/src-tauri/src/lib.rs | Windows: podpisz_tekst podpisuje CONFIRM bez Hello | P3 |
| SEC-06 | średnia | services/core/src/danaco_too/devices.py | Odwołanie urządzenia nie anuluje zadań `queued` | P1 |
| SEC-07 | niska | services/core/src/danaco_too/devices.py | Poziom urządzenia z deklarowanego deviceType | odłożone |
| SEC-08 | niska | services/core/src/danaco_too/api.py | Anonimowe rejestracje zalewają audyt i nonce | P1 |
| SEC-09 | średnia | services/core/src/danaco_too/api.py | Ciało żądania buforowane przed limitem | P1 |
| SEC-11 | niska | apps/windows/src/lib/pomocnik.ts | Windows: zaznaczenie wstawiane surowo w `<<<DANE` | P4 |
| SEC-14 | niska | services/core/src/danaco_too/\_\_main\_\_.py | uvicorn.access zapisuje query string | P1 |
| SEC-17 | niska | apps/windows/src-tauri/src/lib.rs | Mikrofon przez contains("tauri.localhost"); core_url dowolny http | P3 |
| CORE-01 | wysoka | services/worker/src/danaco_too_worker/demon.py | Zadanie workera pada po błędzie bazy, demon żyje | P2 |
| CORE-02 | średnia | services/core/src/danaco_too/queue.py | complete/fail bez kontroli własności; brak dzierżawy | P2 |
| CORE-03 | niska | services/core/src/danaco_too/queue.py | reclaim_stale → deferred bez finished_at | P2 |
| CORE-04 | średnia | services/core/src/danaco_too/integrations/mail.py | mail.send może wysłać odpowiedź wielokrotnie | P2 |
| CORE-05 | niska | services/worker/src/danaco_too_worker/demon.py | SIGTERM przerywa zadanie w pół kroku | P2 |
| CORE-06 | średnia | services/core/src/danaco_too/admin.py | Odwołanie z CLI nie zamyka WS/SSE; SSE nie sprawdza odwołania | P1 |
| CORE-07 | średnia | services/core/src/danaco_too/integrations/handlers.py | Retencja mail_messages → cykliczne ponowne powiadomienia | P2 |
| CORE-08 | średnia | services/core/src/danaco_too/decisions.py | Brak katalogu / zły plik wycofuje decyzje i dubluje powiadomienia | P2 |
| CORE-09 | średnia | services/core/src/danaco_too/conversation.py | Anulowanie tury czekającej na blokadę blokuje przerwania | P2 |
| CORE-10 | średnia | services/core/src/danaco_too/modelgate.py | readline() 64 KiB kończy długą turę E_INTERNAL | P2 |
| CORE-11 | niska | services/core/src/danaco_too/ws.py | Wyciek subskrybenta SSE przed startem generatora | P1 |
| CORE-12 | niska | services/core/src/danaco_too/memory_review.py | memory.review gubi łańcuch przy błędzie planowania | P2 |
| CORE-14 | niska | services/core/src/danaco_too/integrations/classifier.py | ModelPolicyError zatrzymuje synchronizację i paczkę SMS | P2 |
| CORE-15 | niska | services/core/src/danaco_too/retention.py | outbox i conversations bez retencji | P2 |
| CORE-16 | niska | services/core/src/danaco_too/ws.py | Osierocone queue.get() i nieanulowane pętle WS | P1 |
| CORE-18 | niska | services/core/src/danaco_too/services.py | Błąd decyzji blokuje orders.odpytaj i reclaim_stale | P2 |
| CLI-01 | wysoka | apps/web/src/ui/app.ts | 401/4401 traktowane jak odwołanie: kasowanie tożsamości | P3 |
| CLI-02 | średnia | apps/android/…/AppContainer.kt | Funkcje telefonu na atrapie; /api/telefon/zdarzenia nieużywana | odłożone |
| CLI-03 | wysoka | apps/web/src/core/klient.ts | Historia ładuje tylko pierwszą stronę | P3 |
| CLI-04 | średnia | apps/web/src/ui/app.ts | Skrzynka nadawcza wysyła do złej/pustej rozmowy | P3 |
| CLI-05 | średnia | apps/web/src/core/rozmowa.ts | Wysłanie w trakcie strumienia rozbija odpowiedź | P3 |
| CLI-06 | średnia | apps/extension/src/lib/nagrywarka.ts | Mikrofon zostaje włączony po anulowaniu | P4 |
| CLI-07 | średnia | apps/windows/src-tauri/src/lib.rs | Przechwycenie zaznaczenia przez Ctrl+C przy Ctrl+Alt; utrata schowka | odłożone |
| CLI-08 | średnia | apps/web/src/ui/ekran-dostepy.ts | „device_password” bez weryfikacji użytkownika (web, Windows) | P3 |
| CLI-09 | średnia | apps/web/src/ui/ekran-ustawienia.ts | Wybór motywu nieosiągalny z klawiatury | P4 |
| CLI-10 | średnia | apps/web/src/ui/ekran-rozmowa.ts | role=log przebudowywany przy każdym fragmencie | P4 |
| CLI-11 | średnia | apps/windows/src/lib/ws.ts | Brak watchdogu i limitu gotowości połączenia | P3 |
| CLI-12 | niska | apps/windows/src/pomocnik.ts | Pomocnik wysyła przed stream.ready; brak limitu „oczekiwanie” | P4 |
| CLI-13 | niska | apps/windows/src-tauri/src/lib.rs | Wyjście nie wyrejestrowuje AppBar; brak ABN_* | odłożone |
| CLI-14 | niska | apps/android/…/OutgoingSmsQueue.kt | SMS bez górnej granicy spóźnienia, brak SENDING | odłożone |
| CLI-15 | niska | apps/android/…/core/CoreApi.kt | TTS Android: limit znaków zamiast bajtów, Markdown | odłożone |
| CLI-17 | niska | apps/browser-extension/package.json | Martwy duplikat rozszerzenia | P5 |
| CLI-19 | niska | apps/web/src/ui/app.ts | „Odłącz urządzenie” ignoruje odmowę Hello | P3 |
| CLI-20 | niska | apps/extension/src/lib/przegladarka.ts | „Zapytaj o tę stronę”: zła karta, brak activeTab | P4 |
| CLI-21 | niska | apps/web/src/ui/ekran-wiadomosci.ts | Wyścig filtrów, brak blokady Wyślij/Odrzuć | P4 |
| KON-01 | średnia | services/core/src/danaco_too/ws.py | Koperty sms.*/call.* z Androida odrzucane | odłożone |
| KON-02 | średnia | tests/security/test_sec_manifesty.py | Testy CSP sprawdzają martwe rozszerzenie i się pomijają | P5 |
| KON-03 | niska | apps/browser-extension | Martwy duplikat wpięty w workspace i testy | P5 |
| KON-04 | niska | tests/performance/budzety_rozmiaru.sh | Budżet ZIP szuka '*browser-extension*' | P5 |
| KON-06 | średnia | tools/ladder.sh | Drabina nie uruchamia testów TS/Kotlin/Rust | P5 |
| KON-07 | średnia | tests/e2e/platformy.py | E2E platform przechodzą pozornie (brak adaptera) | P5 |
| KON-10 | średnia | services/core/src/danaco_too/api.py | Brak negocjacji wersji kontraktu | odłożone |
| KON-11 | niska | apps/web/src/styles/too.css | Kopie tokenów nieświeże i niesprawdzane | P5 |
| KON-12 | niska | apps/extension/package.json | typecheck bez typescript; test nie działa na Node 22 | P5 |
| KON-13 | niska | contracts/fixtures/README.md | Brak wspólnych wektorów podpisów | P5 |
| KON-14 | niska | contracts/README.md | README podają kontrakt 0.2.0 | P5 |
| JAK-01 | średnia | tools/check-freshness.sh | Świeżość zawodzi przy `__pycache__` | P5 |
| JAK-02 | średnia | tools/ladder.sh | ruff pomijany, gdy nie ma go w PATH | P5 |
| JAK-03 | średnia | tests/security/skany.sh | SEC11 zielone przy awarii skanera | P5 |
| JAK-04 | niska | tests/performance/budzety_rozmiaru.sh | Budżet ZIP pomija wydawane apps/extension | P5 |
| JAK-06 | niska | tests/integration/core/test_serwer_proba.py | Nieczytany stdout=PIPE serwera | P5 |
| JAK-07 | niska | .gitignore | Brak *.egg-info | P5 |
| JAK-09 | niska | tools/ladder.sh | bash -n tylko dla tools/*.sh i .githooks | P5 |
| JAK-10 | średnia | tools/secret-scan.sh | Skan sekretów pomija nazwy spoza ASCII | P5 |
| JAK-11 | niska | docs/runbooks/wydanie.md | Zła ścieżka dowodu ladder release; README o deploy/ | P5 |
| JAK-12 | średnia | tests/security/test_sec_manifesty.py | Testy manifestów sprawdzają starsze rozszerzenie | P5 |
| JAK-14 | niska | tools/release/publish.sh | Zdalny krok przenosi wszystkie .*.nowy | P5 |

Kolejność priorytetów: wysokie (SEC-01, SEC-02, CORE-01, CLI-01, CLI-03) → średnie → niskie. Każdy pakiet zaczyna od ustaleń o najwyższej wadze.

| Pakiet | Zakres | Ustalenia | Wysokie |
|---|---|---|---|
| P1 | Rdzeń: bezpieczeństwo API, urządzeń, wykonawcy, strumieni + jedyna zmiana kontraktu | 10 | SEC-01, SEC-02 |
| P2 | Rdzeń: kolejka, worker, poczta, decyzje, rozmowy, retencja | 13 | CORE-01 |
| P3 | Klienci: tożsamość, połączenie, historia, potwierdzenia (web, logika rozszerzenia, natywny Windows) | 9 | CLI-01, CLI-03 |
| P4 | Klienci: UI i dostępność, głos, pomocnik Windows, panel rozszerzenia | 7 | — |
| P5 | Narzędzia, testy, wydanie, porządki repozytorium, dokumentacja | 21 (drobne) | — |

---

## P1 — Rdzeń: bezpieczeństwo API, urządzeń, wykonawcy i strumieni (+ zmiana kontraktu)

**Ustalenia:** SEC-01, SEC-02, SEC-03, SEC-06, SEC-08, SEC-09, SEC-14, CORE-06, CORE-11, CORE-16.

**Pliki (wyłącznie):**
- `services/core/src/danaco_too/api.py`, `policy.py`, `executor.py`, `devices.py`, `admin.py`, `aplikacja.py`, `__main__.py`, `ws.py`, `hub.py`, `auth.py`, `dostepy.py`, `privilege_broker.py`
- nowe: `services/core/src/danaco_too/odwolania.py`, `services/core/src/danaco_too/limit_ciala.py`
- kontrakt: `contracts/contract.json` oraz wszystkie wytwory regeneracji: `packages/typescript/contract/**`, `packages/kotlin/contract/**` (bez ręcznego `build.gradle.kts`), `packages/python/danaco_too_contract/**`, `apps/windows/src-tauri/src/contract.rs`
- testy: `services/core/tests/test_policy.py`, `test_dostepy.py`, `test_hub.py`, `test_auth.py`, `test_konfiguracja_dziennik.py`, nowe `services/core/tests/test_executor.py` i `services/core/tests/test_limit_ciala.py`; `tests/contract/test_trasy_kontrakt.py`, `tests/contract/test_koperta_kontrakt.py`; `tests/security/test_sec_urzadzenia.py`, `test_sec_audyt_logi.py`, `conftest.py`, `znane_bledy.py`; `tests/integration/core/test_urzadzenia.py`, `test_rozmowy_ws.py`, `test_pamiec.py`, `test_dostepy.py`, `pomocnik.py`
- dokumentacja: `docs/design/dostepy.md`

**Zmiany:**
1. **SEC-01.** W `api.py` `dodaj_zadanie` odrzucać (ApiError `E_FORBIDDEN`, audyt odmowy) rodzaje systemowe. Lista zastrzeżona to wszystkie rodzaje rejestrowane przez workera: `exec.*`, `mail.*`, `calendar.*`, `sms.*`, `phone.*`, `integrations.*`, `memory.*`, `retention.*`, `agents.*`, `credential.*` (zweryfikować grepem `obslugi_domyslne`, `obslugi_integracji`, `obslugi_wykonawcze`, planista). Wyjątek stanowi jawna lista dozwolona `{"mail.sync", "calendar.sync"}`. Dowolne inne rodzaje bez obsługi (np. `wysylka`, `x`, `test.zadanie` z testów) nadal przechodzą. W `policy.py` dodać akcję `exec.run: ("critical", True)` do klasyfikacji audytu. W `executor.py` (`exec_server`, `exec_computer`) dopisywać audyt startu i końca przez `wykonawca.broker.audyt.record(...)`: aktor = `created_by` zadania, akcja `exec.run`, params {job, server/computer, sudo, `command_sha256`, exit}, bez treści polecenia. Sygnatura `obslugi_wykonawcze(wykonawca)` zostaje bez zmian, bo `demon.py` należy do P2.
2. **SEC-02.** W `executor.py` walidować `server` wzorcem `^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$` (lub `dostepy.WZORZEC_HOSTA`) przed użyciem, także bez sudo. Bez sudo wymagać aktywnego wpisu `server_sudo` o tej nazwie w sejfie (metoda odczytu metadanych z `Sejf`/`PrivilegeBroker`; można ją dodać w `privilege_broker.py`/`dostepy.py`). Do `OPCJE_SSH` dodać `-o ProxyCommand=none -o PermitLocalCommand=no`. W `argv_ssh_serwera` i `argv_ssh_komputera` umieścić `--` PRZED celem: `[ssh, opcje…, "--", cel, polecenie]`.
3. **SEC-03.** W dekoratorze `trasa`: gdy `policy.poziom_dzialania(akcja) == "critical"`, wywołać `policy.wymagaj_potwierdzenia` na kanonicznym ciele (bez `confirmation`). `memory.delete_hard` (akcja wybierana w handlerze `usun_pamiec`) wymaga `confirmation` w ciele DELETE. Kanoniczne ciało dla podpisu to `{"id": <id>, "twarde": true}`; regułę opisać w kontrakcie. `device.revoke` przeklasyfikować na `("change", True)` z uzasadnieniem w docstringu `policy.py`: natychmiastowe odcięcie skradzionego urządzenia nie może czekać na biometrię, tak jak `access.revoke`. `autonomy.level3` bez zmian zachowania, tylko opis w docstringu. **Zmiana kontraktu:** nowy typ `MemoryDeleteRequest` z opcjonalnym polem `confirmation` (typ `CredentialConfirmation`), wymaganym przy `twarde=1`, jako payload `memory.delete`. Zaktualizować opis `device.revoke` (już nie „krytyczne”). Uruchomić `node contracts/generate/generate.mjs` i zatwierdzić WSZYSTKIE wytwory. `contractVersion` bez zmiany (zmiana zgodna wstecz), chyba że test kontraktowy wymaga inaczej. Zaktualizować docstring `policy.py` i `docs/design/dostepy.md` (§ działania krytyczne). Do §3 dopisać uczciwą uwagę: dziś potwierdzenie podpisuje zwykły klucz urządzenia (kontekst SEC-04, odłożone).
4. **SEC-06.** `DeviceService.revoke`: `UPDATE jobs SET state='rejected', finished_at=now(), decided_by=… WHERE state IN ('pending_approval','queued') AND (created_by=$1 OR decided_by=$1)`. Powiązane otwarte `mail_drafts` (stany `pending_approval`, `scheduled`, powiązanie przez payload zadania `mail.send`; sprawdzić schemat 0010) ustawić na `cancelled`. W obsługach `exec.*` (`executor.py`) przed wykonaniem sprawdzać `SELECT revoked_at FROM devices WHERE id=…` dla `created_by` typu `device:*`. Odwołane urządzenie oznacza `ApiError`, czyli brak wykonania, oraz wpis audytu.
5. **SEC-08.** W trasie rejestracji sprawdzać `limiter_kodow.zablokowany()` PRZED `authenticate_registration` i `zuzyj_nonce`. Wpisy audytu `device.register error:*` throttlować jak `auth.failed` (1/s + licznik zbiorczy). Limiter zostaje globalny.
6. **SEC-09.** Nowe middleware ASGI `limit_ciala.py`, zarejestrowane w `aplikacja.py`. Przy `Content-Length` > limit zwraca odpowiedź błędu `E_BAD_REQUEST` (status jak dla obecnego przekroczenia w `cialo_json`, bez nowego kodu błędu). Strumień przerywa po przekroczeniu limitu, zanim zadziała uwierzytelnienie. Limit 2 MB (`LIMIT_CIALA_B`), dla `/api/glos/rozpoznaj` `konfiguracja.speech_max_audio_bytes`. W `cialo_json` czytać `request.stream()` z licznikiem. Ustawienia Caddy i systemd są w danaco-config (poza repo), więc wystarczy uwaga w opisie zmian.
7. **SEC-14.** `__main__.py`: `uvicorn.run(..., access_log=False)`.
8. **CORE-06.** `devices.revoke` po zatwierdzeniu wykonuje `pg_notify('too_revoke', device_id)`. Nowy `odwolania.py` (NasluchOdwolan: osobne połączenie, `add_listener`, wywołanie `hub.disconnect_device`) uruchamiany i zatrzymywany w `cykl_zycia` w `aplikacja.py`. Pliku `services.py` NIE zmieniać, bo należy do P2. W pętli SSE (`zdarzenia_sse`, przy heartbeat) i w `_petla_czasu` WS co ≥30 s sprawdzać `revoked_at` i zamykać strumień (WS kodem 4403).
9. **CORE-11.** W `zdarzenia_sse` kod od `subscribe` do `return StreamingResponse` objąć `try/except BaseException: hub.unsubscribe(...); raise` (albo przenieść subskrypcję do generatora). Dla trybu odczytu nie subskrybować.
10. **CORE-16.** W `_petla_zapisu` i generatorze SSE owinąć `odbior = create_task(queue.get())` w `try/finally: odbior.cancel()`. W `ws_endpoint` objąć `asyncio.wait` blokiem `try/finally`, który anuluje i `gather`-uje wszystkie trzy zadania.

**Testy:**
- `test_sec_urzadzenia.py`: POST /api/kolejka z `exec.server`/`exec.computer`/`mail.send` daje 403, a `mail.sync` przechodzi. Odwołanie anuluje `queued` (z `delaySeconds`) i zadania zatwierdzone przez odwołane urządzenie. `DELETE ?twarde=1` bez confirmation daje 403 (`E_FORBIDDEN`), a z poprawnym confirmation 200.
- `test_executor.py`: cel `-oProxyCommand=x` odrzucony; `--` przed celem; obecne `ProxyCommand=none`; brak wpisu w sejfie daje błąd; audyt start/koniec bez treści polecenia; odwołany zleceniodawca nie wykonuje.
- `test_limit_ciala.py`: 2 MB+1 przez Content-Length i strumień bez nagłówka; wyższy limit dla `/api/glos/rozpoznaj`.
- `test_sec_audyt_logi.py`: GET `/api/pamiec/szukaj?q=PESEL…` nie trafia do dziennika (rekordy `uvicorn.access` wyłączone, konfiguracja `uvicorn.run` sprawdzana przez monkeypatch).
- `test_urzadzenia.py`/`test_rozmowy_ws.py`: odwołanie z `admin revoke` (osobny DeviceService) zamyka otwarty SSE (przez notify); błąd migawki SSE nie zostawia subskrybenta (`hub.subscribers_count()`); brak ostrzeżeń „Task was destroyed”.
- Zaktualizować `test_pamiec.py` (twarde usunięcie z confirmation, helper w `pomocnik.py`), `test_policy.py` (device.revoke=change, exec.run) i testy kontraktowe.

**Kryteria akceptacji:** wszystkie powyższe testy przechodzą. `node contracts/generate/generate.mjs` nie zmienia już niczego (git diff po regeneracji pusty). `bash tools/check-freshness.sh` zielony. `PYTHON=/home/user/danaco-too/.venv/bin/python tools/ladder.sh fast` zielony. Zmienione są wyłącznie pliki z listy.

---

## P2 — Rdzeń: kolejka, worker, poczta, decyzje, rozmowy, retencja

**Ustalenia:** CORE-01, CORE-02, CORE-03, CORE-04, CORE-05, CORE-07, CORE-08, CORE-09, CORE-10, CORE-12, CORE-14, CORE-15, CORE-18.

**Pliki (wyłącznie):**
- `services/worker/src/danaco_too_worker/demon.py`, `planista.py`, `__main__.py`
- `services/core/src/danaco_too/worker.py`, `queue.py`, `retention.py`, `services.py`, `decisions.py`, `conversation.py`, `modelgate.py`, `memory_review.py`
- `services/core/src/danaco_too/integrations/mail.py`, `handlers.py`, `classifier.py`, `phone.py`, `jmap.py`
- nowe migracje: `databases/too/migrations/0013-niezawodnosc-kolejki-poczty.sql` + `0013-niezawodnosc-kolejki-poczty.down.sql`; `databases/too/migrations/README.md`
- testy: `services/worker/tests/test_planista.py`, nowy `services/worker/tests/test_demon.py`; `services/core/tests/test_modelgate.py`, `test_klasyfikator.py`, `test_decyzje_zlecenia.py`, `test_schemat_sql.py`, nowy `services/core/tests/test_rozmowa_przerwanie.py`; `tests/integration/core/test_kolejka.py`, `test_integracje.py`, `test_audyt_retencja.py`, `test_migracje.py`, `test_decyzje_agenci_autonomia.py`; `tests/integration/mocks/mock_jmap.py`
- dokumentacja: `services/core/README.md`, `services/worker/README.md`, `docs/runbooks/rdzen-model-glos-pamiec-agenci.md`

**Zmiany:**
1. **CORE-01.** `demon.uruchom`: `asyncio.wait({worker, planista, czekanie_na_zatrzymanie}, return_when=FIRST_COMPLETED)`. Jeśli pierwsze skończy się zadanie robocze (wyjątek), zalogować je i zwrócić błąd. `__main__` workera kończy się wtedy kodem ≠0, żeby systemd zrestartował usługę. Opcjonalnie w `Worker.run_forever` nadzorca z backoffem (1→30 s), który ponownie zakłada `add_listener`.
2. **CORE-02.** `complete(job_id, worker_id, attempts)` i `fail(..., worker_id, attempts)` dostają w WHERE `state='running' AND locked_by=$w AND attempts=$n`. Przy 0 wierszach: ostrzeżenie „utrata dzierżawy” i brak zmian, a `fail` zwraca `"lost"`. Heartbeat: w `Worker.run_once` zadanie pomocnicze co 60 s wykonuje `UPDATE jobs SET locked_at=now() WHERE id=$1 AND locked_by=$2` (nowa metoda `JobQueue.heartbeat`) i jest anulowane w `finally`. W README i runbooku opisać, że uruchamia się jeden proces workera (`danaco_too_worker`), a `python -m danaco_too.worker` służy tylko do retencji i diagnostyki, oraz opisać konflikt.
3. **CORE-03.** `reclaim_stale`: `finished_at = CASE WHEN attempts >= max_attempts THEN now() ELSE NULL END`. Reguła retencji `jobs_finished` używa `coalesce(finished_at, run_at, created_at)`. Migracja 0013 jednorazowo uzupełnia `finished_at` dla `done/failed/rejected/deferred` z NULL.
4. **CORE-04.** Migracja 0013 dodaje do `mail_drafts` kolumny `sending_started_at timestamptz NULL` i `message_id_header text NULL`. Stanu w CHECK NIE zmieniamy, bo kontrakt opisuje stany szkicu. `send_job`: atomowo `UPDATE … SET sending_started_at=now(), message_id_header=coalesce(message_id_header, <własny Message-ID>) WHERE id=$1 AND state IN ('scheduled','pending_approval') AND sending_started_at IS NULL RETURNING`. Wysyłka ustawia nagłówek Message-ID. Przy ponowieniu z `sending_started_at IS NOT NULL` najpierw sprawdzić w JMAP (`Email/query` po nagłówku Message-ID w Sent, nowa metoda w `jmap.py`, obsługa w `mock_jmap.py`) i oznaczyć `sent`, a dopiero przy braku wysłać ponownie. Błąd ostateczny oznacza `failed`.
5. **CORE-05.** Flaga zatrzymania w `Worker`, sprawdzana między zadaniami. Po sygnale czekać na bieżące zadanie maksymalnie 30 s, potem `cancel`. W `run_once` obsłużyć `CancelledError` przez `await asyncio.shield(kolejka.fail(id, "przerwane", retry=True, …))` i `raise`. Poprawić docstring `uruchom`, a w README workera podać zalecany `TimeoutStopSec` ≥ 40 s (jednostki są w danaco-config).
6. **CORE-07.** `sync_mailbox` pomija wiadomości z `received_at < now() - retention_third_party_content_days`: bez insertu, klasyfikacji i powiadomienia. `integrations.cleanup` nie kasuje wiadomości z otwartym szkicem (`NOT EXISTS mail_drafts … state IN ('pending_approval','scheduled')`).
7. **CORE-08.** `synchronizuj` wycofuje tylko decyzje, których `export_key` nie odpowiada żadnemu plikowi `*.json` w katalogu, niezależnie od poprawności treści. Gdy katalog nie istnieje, nie wycofuje niczego. Plik niepoprawny nie zmienia jego decyzji.
8. **CORE-09.** `ConversationService`: osobno zadanie aktywne (po zdobyciu blokady) i oczekujące. Całe `async with blokada` objąć `try/except CancelledError`. Przy przerwaniu użytkownika wykonać discard z `_przerwane` i opublikować `chat.end(reason=interrupted)` także dla tury oczekującej. `cancel()` przerywa turę aktywną i oczekujące. Przerwanie oznaczać per zadanie, a nie per rozmowa.
9. **CORE-10.** `create_subprocess_exec(..., limit=16*1024*1024)`. `ValueError`/`LimitOverrunError` z `readline` mapować na `ModelUnavailable`.
10. **CORE-12.** `zaplanuj_przeglad` łapie tylko `ApiError` z `code == "E_CONFLICT"`, a inne błędy przepuszcza. Planista (`planista.petla`) cyklicznie, np. raz na dobę, woła `zaplanuj_przeglad` (samoleczenie).
11. **CORE-14.** `klasyfikuj` i `_tresc_szkicu` łapią też `ModelPolicyError`: wtedy wynik z reguł, `reasons += "model: naruszenie zasad"` i ostrzeżenie w dzienniku bez treści. `PhoneEventService.ingest`: zdarzenie i powiadomienie w jednej transakcji.
12. **CORE-15.** Retencja: `outbox` w stanach `sent/expired/cancelled` z `send_at` starszym niż 7 dni, `conversations` bez wiadomości starsze niż retencja rozmów (albo wyzerowanie `title`). `model_usage` zostaje bez zmian i z komentarzem.
13. **CORE-18.** `services._petla`: każdy z trzech kroków w osobnym `try/except` z ograniczeniem powtarzalnego logowania (≤1/min na krok). `decisions.synchronizuj`: `try/except` per plik (plik liczony jako niepoprawny), walidacja `point_nr` (0 ≤ n ≤ 2^31−1).

**Testy:**
- `test_demon.py`: `claim` rzuca `PostgresConnectionError`, a `uruchom` kończy się błędem lub pętla wraca. SIGTERM w trakcie zadania: zadanie kończy się albo zostaje zwolnione przez `fail` (nie wisi w `running`).
- `test_kolejka.py`: spóźnione `complete` nie nadpisuje zadania przejętego przez innego workera; heartbeat przedłuża `locked_at`; `reclaim_stale` ustawia `finished_at` przy wyczerpaniu prób.
- `test_integracje.py`: ponowienie `mail.send` po timeout nie wysyła drugi raz, gdy wiadomość jest w Sent (mock JMAP); stare wiadomości nie wracają po cleanup; szkic otwarty chroni wiadomość.
- `test_decyzje_zlecenia.py`: ucięty plik i brak katalogu nie wycofują decyzji; `point_nr > 2^31` nie blokuje innych plików.
- `test_rozmowa_przerwanie.py`: anulowanie tury B czekającej na blokadę daje `chat.end(interrupted)` dla B, kolejne `cancel()` działa.
- `test_modelgate.py`: wiersz > 64 KiB.
- `test_klasyfikator.py`: `ModelPolicyError` daje wynik z reguł.
- `test_audyt_retencja.py`: outbox i conversations.
- `test_migracje.py`/`test_schemat_sql.py`: 0013 w górę i w dół.
- `test_planista.py`: cykliczne `zaplanuj_przeglad`.

**Kryteria akceptacji:** testy przechodzą (integracyjne z bazą przez krok 6 drabiny). Migracja ma `.down`. Brak zmian kontraktu. `PYTHON=/home/user/danaco-too/.venv/bin/python tools/ladder.sh fast` zielony. Zmienione są wyłącznie pliki z listy.

---

## P3 — Klienci: tożsamość, połączenie, historia i potwierdzenia

**Ustalenia:** CLI-01, CLI-03, CLI-04, CLI-05, CLI-08, CLI-11, CLI-19, SEC-05, SEC-17 (części Android odłożone).

**Pliki (wyłącznie):**
- web: `apps/web/src/ui/app.ts`, `apps/web/src/core/klient.ts`, `ws.ts`, `rozmowa.ts`, `podpis.ts`, nowy `apps/web/src/core/czas.ts`, `apps/web/src/ui/ekran-dostepy.ts`, `apps/web/src/tekst/pl.ts`, `contracts/tekst-pl.json` (eksport: `node apps/web/tools/eksport-tekstow.ts`)
- rozszerzenie: `apps/extension/src/lib/rozmowa.ts`, `apps/extension/src/lib/sesja.ts`, nowy `apps/extension/tests/unit/rozmowa.test.ts`
- Windows TS: `apps/windows/src/lib/ws.ts`, `apps/windows/src/lib/rdzen.ts`, `apps/windows/src/platforma/podpis.ts`, `apps/windows/src/platforma/magazyn.ts`, `apps/windows/src/platforma/czas.ts`, `apps/windows/src/main.ts`, `apps/windows/vite.config.ts`
- Windows Rust: `apps/windows/src-tauri/src/lib.rs`, `podpis.rs`, `ustawienia.rs`
- testy: `apps/web/tests/klient.test.ts`, `rozmowa.test.ts`, `ws.test.ts`, `sse.test.ts`, `potwierdzenie.test.ts`, `podpis.test.ts`, `tekst.test.ts`, nowe `apps/web/tests/czas.test.ts` i `apps/web/tests/dostepy.test.ts`; `apps/windows/tests/ws.test.ts`, `ustawienia-rdzen.test.ts`, `platforma.test.ts`

**Zmiany:**
1. **CLI-01.** Tożsamość kasować WYŁĄCZNIE przy `E_DEVICE_REVOKED`/403/4403. Przy 401/4401 nie usuwać klucza. Skorygować zegar z nagłówka `Date` rdzenia (wspólny moduł `apps/web/src/core/czas.ts`, logika jak w `apps/windows/src/platforma/czas.ts`, przesunięcie stosowane w podpisie żądań) i ponowić z backoffem. 4401 po gotowości (timeout okresowego wyzwania) oznacza zwykłe rozłączenie. Dopiero po N≥3 kolejnych 401 z poprawionym zegarem pokazać komunikat z propozycją ponownego parowania, bez automatycznego kasowania. To samo w `apps/extension/src/lib/rozmowa.ts`, gdzie 4401 nie może być zamieniane na wylogowanie; zmiany tylko w `rozmowa.ts`/`sesja.ts`, bo `panel.ts` należy do P4.
2. **CLI-03.** `historia` pobiera wszystkie strony, dopóki `hasMore` (`po` = ostatni `seq`; model wiadomości zwraca `seq`), z rozsądnym limitem (np. 2000 wiadomości) i z przycinaniem do ostatnich N w stanie. Dotyczy web (`klient.ts`, `app.ts`), rozszerzenia (`rozmowa.ts`) i Windows (`lib/rdzen.ts`). Publiczne API `rdzen.ts` (używane przez `apps/windows/src/pomocnik.ts` z P4) musi zostać zgodne wstecz.
3. **CLI-04.** Wpis skrzynki bez `rozmowaId` jest zakładany na rozmowę w `wyslijSkrzynke`, a nie wysyłany do bieżącej rozmowy. `nowaRozmowa`/`otworzRozmowe` porzucają osierocone wpisy (toast). Nigdy nie wywoływać API z pustym id. Błąd pojedynczej pozycji oznacza `continue`, nie `break`. To samo w rozszerzeniu.
4. **CLI-05.** Reduktor (`core/rozmowa.ts`, wspólny z rozszerzeniem) szuka dymka asystenta w stanie „strumień” w całej liście (lub po kluczu tury), a nie tylko ostatniego. Nowy dymek użytkownika trafia za trwającą odpowiedzią. `zakonczOdpowiedz` zamyka właściwy dymek.
5. **CLI-08 i SEC-05.** Rust: usunąć `PREFIKS_POTWIERDZENIA` z `podpis::dozwolony_tekst`. Nowe polecenie `podpisz_potwierdzenie(akcja, cialo)` samo liczy SHA-256 kanonicznego ciała (reguła jak w `auth.skrot_ciala_potwierdzenia`: sort_keys, bez spacji, ensure_ascii=False), wywołuje `stan.zgoda.potwierdz` (Windows Hello), wyznacza `method` w Rust i dopiero wtedy podpisuje. Zarejestrować je w `invoke_handler`. `apps/windows/src/platforma/podpis.ts` woła nowe polecenie. Web (`ekran-dostepy.ts`, `core/podpis.ts`): bez natywnego potwierdzenia platformy nie składać `device_password` po samym kliknięciu, tylko zablokować dodanie dostępu z komunikatem „Dodawanie dostępów wymaga aplikacji Android lub Windows (Windows Hello)”. Ścieżka Windows (alias/wstrzyknięcie platformy) działa przez Hello.
6. **CLI-11.** `apps/web/src/core/ws.ts` i strumień SSE w `klient.ts`: limit ~15 s na `stream.ready`/nagłówki SSE i watchdog ciszy ~35 s (każda ramka, w tym `system.heartbeat`), niezależnie od stanu `ok`. W `apps/windows/src/lib/ws.ts` (SesjaWs) ta sama logika: limit na wyzwanie i `stream.ready` oraz watchdog. Publiczne API SesjaWs (stany i callbacki) zachować zgodne wstecz, bo P4 z niego korzysta.
7. **CLI-19.** `zapomnijUrzadzenie` propaguje błąd `magazyn.usun()`. Przy odmowie Hello zostaje w Ustawieniach z komunikatem „Nie odłączono — brak zgody”. Przy odwołaniu (403) czyścić tożsamość bez Hello: nowe polecenie Rust bez zgody albo lokalne oznaczenie nieważności w `magazyn.ts`.
8. **SEC-17.** `zezwol_na_mikrofon`: parsować URI i porównywać dokładnie schemat i host (`https://tauri.localhost`, `http://tauri.localhost`). `normalizuj_adres` dopuszcza http tylko dla `127.0.0.1`/`localhost`/`[::1]`. `ustaw_adres_rdzenia` po sparowaniu wymaga `stan.zgoda.potwierdz`.

Teksty UI dodawać w `apps/web/src/tekst/pl.ts` i eksportować do `contracts/tekst-pl.json`. P4 nie dodaje tekstów do `pl.ts`.

**Testy:**
- `czas.test.ts`: korekta z nagłówka Date.
- `klient.test.ts`/`sse.test.ts`: 401 nie kasuje tożsamości, 403 `E_DEVICE_REVOKED` kasuje; paginacja `hasMore`; timeout nagłówków SSE.
- `ws.test.ts` (web i windows): brak `stream.ready` po 15 s oznacza ponowienie; cisza 35 s oznacza zerwanie.
- `rozmowa.test.ts`: wiadomość w trakcie strumienia.
- `extension/tests/unit/rozmowa.test.ts`: 4401 po gotowości bez wylogowania; skrzynka bez celu.
- `dostepy.test.ts`: web bez platformy nie składa confirmation.
- `ustawienia-rdzen.test.ts`: http tylko localhost.
- Rust: testy jednostkowe w `podpis.rs` (CONFIRM odrzucony przez `dozwolony_tekst`), `ustawienia.rs` (normalizacja) oraz test dopasowania origin mikrofonu (funkcja czysta, poza `#[cfg(windows)]`).

**Kryteria akceptacji:**
- `cd apps/web && node --test 'tests/*.test.ts'` zielone.
- `cd apps/extension && node --test 'tests/unit/*.test.ts'` zielone.
- `node apps/web/tools/eksport-tekstow.ts --sprawdz` zgodny.
- `cargo test --manifest-path apps/windows/src-tauri/Cargo.toml --lib` uruchomione, jeśli się buduje. Jeśli kontener nie ma bibliotek Tauri/WebView lub sieci, to co najmniej `rustfmt --check` na zmienionych plikach, a ograniczenie trzeba opisać.
- Testy Windows TS (vitest) uruchomione, jeśli są dostępne, a w przeciwnym razie ograniczenie opisane.
- `PYTHON=/home/user/danaco-too/.venv/bin/python tools/ladder.sh fast` zielony.
- Zmienione są wyłącznie pliki z listy.

---

## P4 — Klienci: interfejs, dostępność, głos, pomocnik Windows, panel rozszerzenia

**Ustalenia:** CLI-06, CLI-09, CLI-10, CLI-12, CLI-20, CLI-21, SEC-11.

**Pliki (wyłącznie):**
- web: `apps/web/src/ui/ekran-rozmowa.ts`, `ekran-ustawienia.ts`, `ekran-wiadomosci.ts`, `ekran-decyzje.ts`; test `apps/web/tests/ekrany.test.ts`
- rozszerzenie: `apps/extension/src/panel.ts`, `apps/extension/src/lib/przegladarka.ts`, `nagrywarka.ts`, `glos.ts`, `glos-logika.ts`, `kontekst.ts`, `apps/extension/README.md`; testy `apps/extension/tests/unit/glos.test.ts`, `kontekst.test.ts`, nowy `apps/extension/tests/unit/nagrywarka.test.ts`, `apps/extension/tests/e2e/**`
- Windows: `apps/windows/src/lib/pomocnik.ts`, `apps/windows/src/lib/glos.ts`, `apps/windows/src/lib/sesja.ts`, `apps/windows/src/pomocnik.ts`; testy `apps/windows/tests/przybornik-glos.test.ts`, `czat.test.ts`, nowy `apps/windows/tests/pomocnik.test.ts`

**Zmiany:**
1. **CLI-06.** `Nagrywarka`: flaga `anulowano` ustawiana w `anuluj`/`zatrzymaj`. Po `await getUserMedia` sprawdzić flagę i od razu zatrzymać ścieżki. Cały kod po `getUserMedia` (konstruktor i `start` MediaRecorder, interwał VAD) w `try/catch` z `zwolnij()`. `SterownikGlosu.start` (rozszerzenie) i `GlosPomocnika` (Windows `lib/glos.ts`) w `catch` wołają `n.anuluj()`.
2. **CLI-09.** `[role=radiogroup]` motywu dostaje obsługę strzałek, Home i End (roving tabindex, `aria-checked`, wybór przy przesunięciu) albo natywne `input type=radio`.
3. **CLI-10.** `ekran-rozmowa.ts` i `panel.ts` (`rysujWatek`) aktualizują tylko zmieniony dymek (`textContent` ostatniego) i dopisują nowe węzły (`append`) zamiast przebudowy `innerHTML` regionu `role=log`. Trwająca odpowiedź ma `aria-busy=true`, zdejmowane po `chat.end`. Zachować zaznaczenie tekstu i pozycję przewinięcia.
4. **CLI-12.** `apps/windows/src/pomocnik.ts`: przed `api.wyslij` czekać (limit ~5 s) na stan „połączono” SesjaWs (istniejące API z `lib/ws.ts`, który zmienia P3 z zachowaniem zgodności). Po `chat.end` albo po upływie limitu zawsze pobrać pełny tekst z `api.historia` i podmienić wynik (`dociagnijZHistorii` bez warunku „przyszedł już tekst”). `GlosPomocnika`: limit 120 s dla stanu „oczekiwanie” (jak `OCZEKIWANIE_NA_ODPOWIEDZ_MS` w rozszerzeniu) i obsługa koperty `error`.
5. **CLI-20.** `zapytajOStrone` w oknie odłączonym używa `tabs.query({active:true, windowId: oknoPrzegladarki})`. Dla przycisku w panelu żądać `chrome.permissions.request` (opcjonalne uprawnienie hosta z gestu) albo kierować przez tło/komendę; wymaga to zmiany manifestu, która należy do P5, więc w razie potrzeby uprawnienia **nie** edytować `scripts/manifest.mjs`, tylko zastosować ścieżkę przez tło lub komendę. Poprawić `apps/extension/README.md`. Test e2e bez haka `e2eKartaDocelowa`, jeśli Playwright jest dostępny.
6. **CLI-21.** `ekran-wiadomosci.ts` i `ekran-decyzje.ts`: licznik generacji `wczytaj()` porównywany po `await`. Przyciski Wyślij i Odrzuć dostają `disabled` + `aria-busy` do końca żądania. `E_CONFLICT` przy zatwierdzaniu oznacza odświeżenie listy, nie toast błędu.
7. **SEC-11.** `apps/windows/src/lib/pomocnik.ts` (`budujPolecenie`) i `lib/glos.ts` (`polecenieGlosowe`) używają `blokDanych`/`bezSterujacych` z `apps/extension/src/lib/kontekst.ts` (w razie potrzeby wyeksportować) ze standardowymi ogranicznikami `<<DANE-ZEWNETRZNE … DANE-ZEWNETRZNE>>`, neutralizacją i usunięciem znaków sterujących.

Nowych tekstów NIE dodawać do `apps/web/src/tekst/pl.ts` (należy do P3). Używać istniejących tekstów albo lokalnych stałych w plikach rozszerzenia i Windows.

**Testy:**
- `ekrany.test.ts`: strzałki w grupie motywów; wyścig filtrów; blokada przycisku; `E_CONFLICT` oznacza odświeżenie; aktualizacja dymka bez wymiany węzłów.
- `nagrywarka.test.ts`: anulowanie w trakcie `getUserMedia`; błąd MediaRecorder zwalnia ścieżki (atrapy `navigator.mediaDevices`).
- `glos.test.ts`.
- `pomocnik.test.ts` (Windows): korpus `tests/security/korpus_wstrzykniec.json` (tylko odczyt) nie wychodzi poza blok; `DANE>>>` w zaznaczeniu zneutralizowane.

**Kryteria akceptacji:**
- `cd apps/web && node --test 'tests/*.test.ts'` zielone.
- `cd apps/extension && node --test 'tests/unit/*.test.ts'` zielone.
- Testy `apps/windows/tests` uruchomione przez `node --test`, jeśli działają bez vitest, a w przeciwnym razie ograniczenie opisane.
- `PYTHON=/home/user/danaco-too/.venv/bin/python tools/ladder.sh fast` zielony.
- Zmienione są wyłącznie pliki z listy.

---

## P5 — Narzędzia, testy, wydanie, porządki repozytorium, dokumentacja

**Ustalenia:** KON-02, KON-03, KON-04, KON-06, KON-07, KON-11, KON-12, KON-13, KON-14, CLI-17, JAK-01, JAK-02, JAK-03, JAK-04, JAK-06, JAK-07, JAK-09, JAK-10, JAK-11, JAK-12, JAK-14.

**Pliki (wyłącznie):**
- `tools/ladder.sh`, `tools/check-freshness.sh`, `tools/secret-scan.sh`, `tools/generate-tokens.mjs`, `tools/release/publish.sh`, `tools/release/build-extension.sh`, `tools/release/wersja.sh`, `tools/release/lib.sh`, `.githooks/pre-commit`
- `tests/security/test_sec_manifesty.py`, `tests/security/skany.sh`, `tests/security/README.md`, `tests/performance/budzety_rozmiaru.sh`, `tests/e2e/platformy.py`, `tests/e2e/README.md`, `tests/integration/core/test_serwer_proba.py`, `tests/integration/mocks/mock_core.py`
- `.gitignore`, `README.md`, `contracts/README.md`, `contracts/fixtures/README.md`, nowy `contracts/fixtures/podpisy.json`, nowe `services/core/tests/test_wektory_podpisow.py` i `apps/web/tests/wektory.test.ts`
- `docs/runbooks/wydanie.md`, `docs/design/README.md`
- `pnpm-workspace.yaml`, `pnpm-lock.yaml`, cały katalog `apps/browser-extension/**` (usunięcie)
- `apps/extension/package.json`, `apps/extension/pnpm-lock.yaml`, nowy `apps/extension/.nvmrc`, `apps/extension/scripts/podmien-tokeny.mjs`, `apps/extension/src/wyglad/tokeny.css`, `apps/web/src/styles/too.css`, `apps/windows/src/wyglad/tokeny.css`, `apps/windows/tools/podmien-tokeny.sh`
- wytwory tokenów (tylko przez `node tools/generate-tokens.mjs`): `packages/typescript/design-tokens/dist/**`, `packages/kotlin/design-tokens/**`

**Zmiany:**
1. **JAK-01.** `check-freshness.sh`: `POMIJANE=(-x build.gradle.kts -x __pycache__ -x '*.pyc')` oraz `export PYTHONDONTWRITEBYTECODE=1`.
2. **JAK-02.** `ladder.sh` szuka ruff kolejno w `$KORZEN/.venv/bin/ruff`, przez `"$PY" -m ruff` (gdy import działa), na końcu w PATH. Na poziomie release brak ruff to błąd.
3. **JAK-09.** `bash -n` po `git ls-files -z '*.sh'` + `.githooks/*` (`read -r -d ''`). Opcjonalny shellcheck, gdy jest dostępny.
4. **KON-06.** Do `fast`, warunkowo gdy jest node, dodać: `node --test 'apps/web/tests/*.test.ts'`, `node --test 'apps/extension/tests/unit/*.test.ts'`, `node apps/web/tools/eksport-tekstow.ts --sprawdz`. Do `full`: `cargo test`, `gradle test`, `tsc`/vitest Windows, gdy narzędzia działają, z jawnym komunikatem przy ich braku. Na poziomie release brak narzędzia to błąd. Każdy nowy krok musi przechodzić na obecnym drzewie. `build-extension.sh` uruchamia testy jednostkowe (i typecheck, jeśli dostępny) przed pakowaniem.
5. **JAK-03.** `skany.sh`: brak pliku wyniku albo niezerowy kod bez raportu ustawia `STATUS=1`, a w heredocach `sys.exit(0)` zamienić na `sys.exit(1)`. `SEC11_WYMAGAJ=1` (ustawiane przez ladder release) zamienia brak narzędzia w błąd.
6. **KON-04 i JAK-04.** `budzety_rozmiaru.sh` szuka `danaco-too-*.zip` w `apps/extension/out` i w `artifacts/release/<bieżąca wersja z contracts/version.json>`. Wspólny próg `BUDZET_ZIP_ROZSZERZENIA=512000` w `tools/release/lib.sh`, używany w obu skryptach. Opcja `--wymagaj` (release) traktuje brak wytworów jako błąd.
7. **KON-02 i JAK-12.** `test_sec_manifesty.py` czyta manifesty `apps/extension` przez `node -e` z `zbudujManifest('chromium'|'firefox')` (`apps/extension/scripts/manifest.mjs`, tylko odczyt) albo z `apps/extension/dist/*/manifest.json`. Asercje dostosować do ADR-3 i realnego projektu (dopuszczone `data:` w `img-src`, bez wymogu `optional_host_permissions`; zakaz `unsafe-inline`/`unsafe-eval`, `externally_connectable`, szerokich `host_permissions`). Bez node test się pomija, ale przy `LADDER_RELEASE` kończy się błędem.
8. **KON-03 i CLI-17.** Usunąć `apps/browser-extension` (`git rm -r`), wpisy w `pnpm-workspace.yaml`, `pnpm-lock.yaml` (`pnpm install --lockfile-only`; bez sieci ręcznie usunąć importer, a ograniczenie opisać), `tools/release/wersja.sh`, `budzety_rozmiaru.sh`, `test_sec_manifesty.py`, `docs/design/README.md`. Przed usunięciem sprawdzić, czy jest tam test, którego brakuje w apps/extension (np. crosscheck podpisów); taki wektor przenieść do `contracts/fixtures/podpisy.json`.
9. **KON-07.** `platformy.py`: gdy `DANACO_TOO_E2E_<P>=1` i brak adaptera, test kończy się porażką (`fail`) zamiast SkipTest. `ladder.sh` w kroku rozszerzenia (release, `LADDER_EXTENSION=1`) wywołuje `pnpm --dir apps/extension run build:e2e && pnpm --dir apps/extension run e2e` (jeśli takie skrypty istnieją) i zlicza skipped w junit (>0 = błąd).
10. **KON-11.** `generate-tokens.mjs` emituje także kopie `apps/web/src/styles/too.css` i `apps/windows/src/wyglad/tokeny.css`, a `podmien-tokeny.mjs`/`podmien-tokeny.sh` czytają z `dist/too.css`. Albo `check-freshness.sh` porównuje zmienne `--too-*` każdej kopii z `dist/too.css`. Zregenerować kopie (brakujące `--too-g-nexus`).
11. **KON-12.** `apps/extension/package.json`: `typescript` (przypięta wersja) w devDependencies plus aktualizacja `apps/extension/pnpm-lock.yaml` (`pnpm --dir apps/extension install --lockfile-only`). Bez sieci zależności nie dodawać, a ograniczenie opisać. `"test": "node --test 'tests/unit/*.test.ts'"`, `engines.node: ">=22.18"`, `.nvmrc`.
12. **KON-13.** `contracts/fixtures/podpisy.json` z wektorami (tekst żądania, wyzwanie WS, rotacja, potwierdzenie: wejście → oczekiwany tekst i SHA-256) wziętymi z istniejących złotych wektorów (`apps/web/tests/potwierdzenie.test.ts`, `podpis.rs` — tylko do odczytu). Testy: `services/core/tests/test_wektory_podpisow.py` (funkcje `auth.py`, tylko import) i `apps/web/tests/wektory.test.ts` (`apps/web/src/core/podpis.ts`, tylko import). Opis reguły kanonizacji w `contracts/fixtures/README.md`. Rust i Kotlin poza zakresem (pliki innych pakietów lub brak SDK).
13. **KON-14.** `contracts/README.md` i `README.md`: zamiast numeru wersji odwołanie „pole contractVersion w contracts/contract.json”. Docstring `mock_core.py` poprawić.
14. **JAK-06.** `test_serwer_proba.py`: stdout serwera do `tempfile.TemporaryFile`, odczyt w `test_zzz` po `seek(0)`.
15. **JAK-07.** `.gitignore`: `*.egg-info/`, `.eggs/`, `.mypy_cache/` (bez globalnego `dist/`).
16. **JAK-10.** `secret-scan.sh`: `git -c core.quotepath=off diff --cached --name-only -z --diff-filter=ACMR` i pętla `read -r -d ''`. Filtr dodanych wierszy: `grep -E '^\+' | grep -vE '^\+\+\+ '`.
17. **JAK-11.** `wydanie.md`: dowód w `artifacts/test-runs/release/<sha>-*.log`. `README.md`: `deploy/` jako zarezerwowany (konfiguracja w danaco-config), skrypty wydania w `tools/release`. Bez wzmianki o `apps/browser-extension`.
18. **JAK-14.** `publish.sh`: zdalny skrypt dostaje jawną listę basename'ów z `PLIKI_DO_WYSLANIA` i przenosi tylko je, po sprawdzeniu `sha256sum` na serwerze. Przed wysyłką wykonać `rm -f .*.nowy`.

**Testy:**
- Test regresji `secret-scan.sh` (repo tymczasowe w `mktemp -d`, plik `dostępy-żółć.txt` z nagłówkiem klucza prywatnego daje rc≠0); może być nowym testem pytest w `tests/security/test_sec_manifesty.py` lub osobnym skryptem w `tools/`.
- `check-freshness.sh` przy obecnym `__pycache__` daje rc=0.
- `test_sec_manifesty.py` bez skipów na drzewie z node.
- `test_wektory_podpisow.py` i `wektory.test.ts`.
- `bash -n` na wszystkich zmienionych skryptach.

**Kryteria akceptacji:**
- `PYTHON=/home/user/danaco-too/.venv/bin/python tools/ladder.sh fast` zielony, z nowymi krokami node.
- Zielony także z `PATH=/usr/bin:/bin:/opt/node22/bin` (ruff z .venv).
- `git grep browser-extension` pusty (poza historią wydań, jeśli istnieje).
- `bash tools/check-freshness.sh` zielony.
- Zmienione są wyłącznie pliki z listy.

---

## Ustalenia odłożone (świadomie nie naprawiamy w tej rundzie)

| Id | Powód |
|---|---|
| SEC-04 | Wymaga decyzji architektonicznej (ADR): osobny klucz potwierdzeń z atestacją Keystore, weryfikacja łańcucha atestacji w rdzeniu, migracja `devices.confirmation_public_key`, zmiana kontraktu parowania i implementacja w Androidzie. Android SDK jest niedostępny w kontenerze. P1 jedynie koryguje nieprawdziwe zdanie w `docs/design/dostepy.md` §3. |
| SEC-07 | Wymaga zmiany kontraktu `device.pair_start` (typ lub poziom urządzenia), interfejsu wyboru w klientach i decyzji właściciela co do weryfikacji atestacji. Waga niska, a kod parowania i tak jest dziś pełnym uprawnieniem. |
| KON-10 | Negocjacja wersji kontraktu wymaga decyzji o polityce zgodności (major/minor dla 0.x) i skoordynowanego wydania wszystkich klientów, w tym Androida (brak SDK). Wprowadzenie samej kontroli w rdzeniu bez klientów odcięłoby zainstalowane aplikacje. |
| KON-01 | Bramka SMS/połączeń to niedokończona funkcja. Trzeba wybrać ścieżkę (koperty w kontrakcie albo POST `/api/telefon/zdarzenia` + kanał `sms.send`), zaprojektować producenta `sms.send` i przepiąć Androida. To decyzja właściciela i praca w Kotlinie bez Android SDK. |
| CLI-02 | Jak KON-01: przepięcie DeviceCoordinator na prawdziwy rdzeń, trwała kolejka i usunięcie martwego UI w Androidzie. Brak Android SDK do budowy i testów. |
| CLI-14 | Kolejka SMS w Androidzie: defekt uśpiony do czasu podłączenia prawdziwego rdzenia (CLI-02). Kotlin bez Android SDK nie jest weryfikowalny w kontenerze. |
| CLI-15 | TTS w Androidzie (limit bajtów, czyszczenie Markdownu, mapowanie błędu). Zmiana w Kotlinie nieweryfikowalna bez Android SDK. Waga niska. |
| CLI-07 | Odczyt zaznaczenia przez UI Automation, oczekiwanie na zwolnienie modyfikatorów i zachowanie wszystkich formatów schowka to kod Win32 (`#[cfg(windows)]`), którego nie da się zbudować ani przetestować w kontenerze Linux. Wymaga sesji na Windows. |
| CLI-13 | Wyrejestrowanie AppBar przy wyjściu i obsługa ABN_* (subclassing okna) to Win32, nieweryfikowalne w kontenerze. Waga niska. |
| Części Android CLI-01, CLI-03, CLI-04, CLI-05 | P3 naprawia web, rozszerzenie i Windows. Odpowiedniki w `apps/android` (EventChannel/TooSession, CoreApi.historia, outbox, Conversation.kt) wymagają Android SDK. Do osobnej rundy na maszynie z SDK. |
