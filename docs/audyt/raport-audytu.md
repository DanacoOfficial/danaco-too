# Audyt Danaco Too: raport końcowy

| | |
|---|---|
| Data | 2026-10-19 |
| Gałąź | `danaco/happy-thompson-rem8n5` (commit bazowy audytu `33d28d2`, plan `0a750f0`) |
| Plan naprawy | [docs/audyt/plan-naprawy.md](plan-naprawy.md) |
| Zakres | 86 ustaleń z czterech obszarów (bezpieczeństwo, rdzeń i baza, klienci, kontrakt/jakość), zweryfikowanych w kodzie |
| Kontrola końcowa | scalenie 5 pakietów (P1–P5), weryfikacja każdego potwierdzonego ustalenia w scalonym kodzie, drabina `fast` i `full`, testy integracyjne na tymczasowym klastrze PostgreSQL |

## 1. Podsumowanie liczb

| Miara | Liczba |
|---|---|
| Ustalenia ogółem | 86 |
| POTWIERDZONE | 69 (wysoka 5, średnia 31, niska 33) |
| ODRZUCONE | 17 |
| DUPLIKAT (werdykt) | 0 — dwie pary ustaleń nakładają się treścią (KON-04/JAK-04, KON-02/JAK-12); każda para ma jedną wspólną poprawkę |
| Naprawione w całości | 56 |
| Naprawione częściowo (części Android odłożone) | 4 (CLI-01, CLI-03, CLI-04, CLI-05) |
| Świadomie odłożone | 9 (SEC-04, SEC-07, KON-10, KON-01, CLI-02, CLI-14, CLI-15, CLI-07, CLI-13) |
| Scalone gałęzie pakietów | 5 (`audyt/p1` … `audyt/p5`), bez konfliktów (zbiory plików rozłączne) |
| Commity kontroli końcowej | 2 poprawki + raport |

Wszystkie 5 ustaleń o wadze **wysokiej** są naprawione: SEC-01 i SEC-02 (zlecanie `exec.*` przez API i wstrzyknięcie opcji `ssh`), CORE-01 (worker po błędzie bazy), CLI-01 (kasowanie tożsamości po 401/4401; część Android odłożona) i CLI-03 (historia tylko z pierwszej strony; część Android odłożona).

## 2. Scalenie pakietów

Kolejność i commity scalające (wszystkie `--no-ff`):

| Pakiet | Gałąź | Commity pakietu | Scalenie |
|---|---|---|---|
| P1 — bezpieczeństwo rdzenia | `audyt/p1` | `5b9f0c8`, `1590f8c` | `ca2d9e4` |
| P2 — kolejka, worker, poczta, decyzje, rozmowy | `audyt/p2` | `c8bf5b1`, `9bebe6b`, `4f6a10c` | `d8748ea` |
| P3 — klienci web, rozszerzenie, Windows | `audyt/p3` | `48eef1a`, `7b60247`, `da6ae6b` | `5ca95d2` |
| P4 — dostępność, dymki, głos, pomocnik Windows | `audyt/p4` | `92597cb`, `324b93c`, `7f1a772` | `517eb92` |
| P5 — kontrakt, drabina, testy, wydanie, porządki | `audyt/p5` | `d5e45d5`, `a136e8e`, `84988da`, `a63adc3` | `af9f730` |

Konflikty: żadne. Zbiory plików pakietów były rozłączne (sprawdzone przed scaleniem), więc wszystkie scalenia przeszły automatycznie. Jedyną interakcję między pakietami wykryły testy (patrz §4, poprawka `9fc2225`).

Kontrakt (`contracts/contract.json`) zmienił wyłącznie P1 (typ `MemoryDeleteRequest`, opisy `device.revoke` i `memory.delete`). Ponowna regeneracja (`node contracts/generate/generate.mjs`, `node tools/generate-tokens.mjs`) daje identyczne wytwory — krok 4 drabiny („świeżość kontraktu i tokenów”) jest zielony po scaleniu.

## 3. Tabela wszystkich ustaleń

Status naprawy: *naprawione* (z pakietem i commitem), *częściowo* (część Android odłożona), *pominięte* (świadomie odłożone — uzasadnienie w §6), „—” dla ustaleń odrzuconych (uzasadnienie odrzucenia w ostatniej kolumnie).

| Id | Kategoria | Waga | Werdykt | Status naprawy | Co zrobiono / dlaczego odrzucono |
|---|---|---|---|---|---|
| SEC-01 | Bezpieczeństwo | wysoka | POTWIERDZONE | naprawione | P1 (1590f8c): POST /api/kolejka odrzuca rodzaje systemowe (E_FORBIDDEN), audyt exec.run start/koniec ze skrótem SHA-256 |
| SEC-02 | Bezpieczeństwo | wysoka | POTWIERDZONE | naprawione | P1 (1590f8c): walidacja nazwy serwera, aktywny wpis server_sudo także bez sudo, ProxyCommand=none, PermitLocalCommand=no, cel po `--`; test z celem -oProxyCommand |
| SEC-03 | Bezpieczeństwo | średnia | POTWIERDZONE | naprawione | P1 (5b9f0c8, 1590f8c): dekorator trasa wymusza confirmation dla tras critical; memory.delete_hard podpis nad {id, twarde:true} (MemoryDeleteRequest w kontrakcie); device.revoke jawnie `change` z uzasadnieniem |
| SEC-04 | Bezpieczeństwo | średnia | POTWIERDZONE | pominięte | Odłożone (ADR: osobny klucz potwierdzeń z atestacją, migracja, Android SDK niedostępny). P1 poprawił nieprawdziwy opis w docs/design/dostepy.md §3 |
| SEC-05 | Bezpieczeństwo | średnia | POTWIERDZONE | naprawione | P3 (da6ae6b): dozwolony_tekst bez CONFIRM; polecenie podpisz_potwierdzenie liczy skrót w Rust, żąda Windows Hello i wyznacza metodę |
| SEC-06 | Bezpieczeństwo | średnia | POTWIERDZONE | naprawione | P1 (1590f8c): revoke odrzuca zadania pending_approval i queued (created_by lub decided_by), szkice poczty → cancelled; exec.* odmawia odwołanemu zleceniodawcy |
| SEC-07 | Bezpieczeństwo | niska | POTWIERDZONE | pominięte | Odłożone: zmiana kontraktu device.pair_start (poziom docelowy) i decyzja o weryfikacji atestacji; waga niska |
| SEC-08 | Bezpieczeństwo | niska | POTWIERDZONE | naprawione | P1 (1590f8c): limiter kodów sprawdzany przed podpisem i nonce; wpisy device.register i auth.failed 1/s z licznikiem suppressed |
| SEC-09 | Bezpieczeństwo | średnia | POTWIERDZONE | naprawione | P1 (1590f8c): middleware ASGI limit_ciala (Content-Length i strumień), wyższy limit dla /api/glos/rozpoznaj; cialo_json czyta strumień z licznikiem. Limity Caddy/systemd w danaco-config (poza repo) |
| SEC-10 | Bezpieczeństwo | wysoka | ODRZUCONE | — | Treść wstawiana jako literał JSON (json.dumps), bez strukturalnego zamknięcia bloku; szkic tylko na żądanie użytkownika, autonomia domyślnie 1 |
| SEC-11 | Bezpieczeństwo | niska | POTWIERDZONE | naprawione | P4 (7f1a772): pomocnik.ts i glos.ts używają blokZaznaczenia/oczyscTekst z rozszerzenia (<<DANE-ZEWNETRZNE …>>); testy z korpusem wstrzyknięć |
| SEC-12 | Bezpieczeństwo | średnia | ODRZUCONE | — | Szkic nie powstaje automatycznie, odpowiedź trafia na sfałszowany adres (do właściciela), DMARC po stronie Stalwart |
| SEC-13 | Bezpieczeństwo | średnia | ODRZUCONE | — | agents.start to zamierzona funkcja full, domyślnie wyłączona; path traversal dotyczy modułu spoza repo |
| SEC-14 | Bezpieczeństwo | niska | POTWIERDZONE | naprawione | P1 (1590f8c): uvicorn.run(access_log=False); test BLAD-C6-07 przestał być expectedFailure |
| SEC-15 | Bezpieczeństwo | niska | ODRZUCONE | — | Params audytu tworzy kod rdzenia ze stałymi kluczami; brak realnej ścieżki (hardening) |
| SEC-16 | Bezpieczeństwo | średnia | ODRZUCONE | — | Zamierzone, udokumentowane zachowanie (Odblokowanie.kt, PolitykaBlokady) |
| SEC-17 | Bezpieczeństwo | niska | POTWIERDZONE | naprawione | P3 (da6ae6b): origin_aplikacji porównuje schemat i host dokładnie; http tylko dla 127.0.0.1/localhost/[::1]; zmiana core_url po sparowaniu wymaga Hello |
| SEC-18 | Bezpieczeństwo | niska | ODRZUCONE | — | Eksporty decyzji pochodzą z zaufanego systemu właściciela; instrukcja to tekst do przepisania |
| CORE-01 | Rdzeń i baza | wysoka | POTWIERDZONE | naprawione | P2 (c8bf5b1): demon czeka na {worker, planista, zatrzymaj}; awaria zadania = AwariaDemona, kod wyjścia 1 (systemd Restart=on-failure). Nadzorca z backoffem (opcjonalny) nie dodany |
| CORE-02 | Rdzeń i baza | średnia | POTWIERDZONE | naprawione | P2 (c8bf5b1): complete/fail z worker_id i attempts (WHERE state='running' AND locked_by AND attempts), heartbeat dzierżawy co 60 s; jeden proces workera udokumentowany |
| CORE-03 | Rdzeń i baza | niska | POTWIERDZONE | naprawione | P2 (c8bf5b1): reclaim_stale ustawia finished_at dla deferred; retencja coalesce(finished_at, run_at, created_at); migracja 0013 uzupełnia stare wiersze |
| CORE-04 | Rdzeń i baza | średnia | POTWIERDZONE | naprawione | P2 (9bebe6b): migracja 0013 (sending_started_at, message_id_header, z .down); atomowy start wysyłki, własny Message-ID, find_sent przy ponowieniu; ostatnia próba → failed |
| CORE-05 | Rdzeń i baza | niska | POTWIERDZONE | naprawione | P2 (c8bf5b1): Worker.zatrzymaj(), 30 s na bieżące zadanie, CancelledError → shield(fail(…,'przerwane', retry)); docstring i README poprawione |
| CORE-06 | Rdzeń i baza | średnia | POTWIERDZONE | naprawione | P1 (1590f8c): pg_notify too_revoke w revoke, nasłuch odwolania.py zamyka strumienie w każdym procesie; WS (4403) i SSE sprawdzają revoked_at co 30 s; test integracyjny revoke przez osobny serwis |
| CORE-07 | Rdzeń i baza | średnia | POTWIERDZONE | naprawione | P2 (9bebe6b): sync_mailbox pomija wiadomości starsze niż retention_third_party_content_days; cleanup nie kasuje wiadomości z otwartym szkicem |
| CORE-08 | Rdzeń i baza | średnia | POTWIERDZONE | naprawione | P2 (4f6a10c): wycofanie wg listy plików *.json (nazwy_eksportow), brak katalogu nic nie wycofuje, błąd pliku liczony jako niepoprawny |
| CORE-09 | Rdzeń i baza | średnia | POTWIERDZONE | naprawione | P2 (4f6a10c): tury aktywne i oczekujące osobno, znacznik przerwania per zadanie, tura czekająca na blokadę dostaje chat.end(interrupted) i audyt |
| CORE-10 | Rdzeń i baza | średnia | POTWIERDZONE | naprawione | P2 (4f6a10c): limit=16 MiB w create_subprocess_exec, ValueError/LimitOverrunError → ModelUnavailable; test z wierszem >64 KiB |
| CORE-11 | Rdzeń i baza | niska | POTWIERDZONE | naprawione | P1 (1590f8c): tryb odczytu bez subskrypcji; try/except BaseException przed startem generatora; BackgroundTask z idempotentnym unsubscribe |
| CORE-12 | Rdzeń i baza | niska | POTWIERDZONE | naprawione | P2 (c8bf5b1): zaplanuj_przeglad łapie tylko ApiError E_CONFLICT; planista woła go przy starcie i raz na dobę (samoleczenie) |
| CORE-13 | Rdzeń i baza | niska | ODRZUCONE | — | Okno 7 dni egzekwuje MemoryService.restore; UPDATE blokuje wiersz, drugie cofnięcie dostaje E_NOT_FOUND |
| CORE-14 | Rdzeń i baza | niska | POTWIERDZONE | naprawione | P2 (9bebe6b): ModelPolicyError w klasyfikatorze i szkicu daje wynik z reguł/szablon; phone.ingest zapisuje zdarzenie i powiadomienie w jednej transakcji |
| CORE-15 | Rdzeń i baza | niska | POTWIERDZONE | naprawione | P2 (4f6a10c): reguły retencji outbox_finished (7 dni) i conversations_empty; model_usage świadomie bez retencji (komentarz w kodzie) |
| CORE-16 | Rdzeń i baza | niska | POTWIERDZONE | naprawione | P1 (1590f8c): odbior.cancel() w try/finally w pętli zapisu WS i generatorze SSE; ws_endpoint anuluje i gather-uje wszystkie zadania w finally |
| CORE-17 | Rdzeń i baza | niska | ODRZUCONE | — | Domyślne wartości poprawne; wada tylko przy świadomie błędnej konfiguracji operatora |
| CORE-18 | Rdzeń i baza | niska | POTWIERDZONE | naprawione | P2 (4f6a10c): każdy krok obserwatora w osobnym try/except z logiem co najwyżej raz na minutę; błąd per plik w synchronizuj; point_nr ge=0, le=2^31-1 |
| CLI-01 | Klienci | wysoka | POTWIERDZONE | częściowo | P3 (48eef1a, 7b60247, da6ae6b): web, rozszerzenie i Windows kasują tożsamość tylko po E_DEVICE_REVOKED/4403; korekta zegara z nagłówka Date (wspólny czas.ts), ponowienie, 4401 po gotowości = zwykłe rozłączenie, propozycja ponownego parowania po 3 odmowach. Android (EventChannel/TooSession) odłożony — brak Android SDK |
| CLI-02 | Klienci | średnia | POTWIERDZONE | pominięte | Odłożone: przepięcie DeviceCoordinator na prawdziwy rdzeń (Kotlin, brak Android SDK; decyzja właściciela wspólna z KON-01) |
| CLI-03 | Klienci | wysoka | POTWIERDZONE | częściowo | P3: historiaPelna (web, rozszerzenie, Windows RdzenApi) pobiera strony po seq do braku hasMore (do 2000 wiadomości, limit 100 stron). Android (CoreApi.historia) odłożony |
| CLI-04 | Klienci | średnia | POTWIERDZONE | częściowo | P3: wpis skrzynki bez rozmowy dostaje rozmowę w wyslijSkrzynke/ponowWiadomosc, osierocone wpisy porzucane z toastem, brak wywołań z pustym id, continue zamiast break (web i rozszerzenie). Android flushOutbox odłożony |
| CLI-05 | Klienci | średnia | POTWIERDZONE | częściowo | P3: reduktor szuka dymka asystenta w stanie 'strumien' w całej liście (web i rozszerzenie). Conversation.kt odłożony |
| CLI-06 | Klienci | średnia | POTWIERDZONE | naprawione | P4 (324b93c, 7f1a772): flaga anulowano i generacja w Nagrywarce, zatrzymanie ścieżek po getUserMedia, zwolnij() przy błędzie; SterownikGlosu i GlosPomocnika wołają anuluj() w catch |
| CLI-07 | Klienci | średnia | POTWIERDZONE | pominięte | Odłożone: kod Win32 (UI Automation, modyfikatory, formaty schowka) niebudowalny i nietestowalny w kontenerze Linux |
| CLI-08 | Klienci | średnia | POTWIERDZONE | naprawione | P3: Windows — podpisz_potwierdzenie z Windows Hello; web — POTWIERDZENIE_NATYWNE=false blokuje dodawanie dostępów z objaśnieniem, bez fałszywego device_password. Kontrola: E2E web dostosowane (beb86dc) |
| CLI-09 | Klienci | średnia | POTWIERDZONE | naprawione | P4 (92597cb): keydown na radiogroup (strzałki z zawijaniem, Home/End), roving tabindex, aria-checked; test w ekrany.test.ts |
| CLI-10 | Klienci | średnia | POTWIERDZONE | naprawione | P4 (92597cb, 324b93c): synchronizujDymki aktualizuje tylko zmieniony dymek i dopisuje nowe przez append, aria-busy na trwającej odpowiedzi; to samo w panel.ts rozszerzenia |
| CLI-11 | Klienci | średnia | POTWIERDZONE | naprawione | P3 (48eef1a, 7b60247): limit 15 s na stream.ready/nagłówki SSE i watchdog ciszy 35 s (web WS, SSE, Windows SesjaWs); watchdog app.ts niezależny od stanu 'ok' |
| CLI-12 | Klienci | niska | POTWIERDZONE | naprawione | P4 (7f1a772): zapewnijSesje czeka do 5 s na 'polaczono'; po chat.end pełny tekst z historii; limit 120 s dla 'oczekiwanie' i obsługa koperty error |
| CLI-13 | Klienci | niska | POTWIERDZONE | pominięte | Odłożone: wyrejestrowanie AppBar i obsługa ABN_* (Win32, subclassing) nieweryfikowalne w kontenerze; waga niska |
| CLI-14 | Klienci | niska | POTWIERDZONE | pominięte | Odłożone: kolejka SMS Androida (defekt uśpiony do czasu CLI-02), brak Android SDK |
| CLI-15 | Klienci | niska | POTWIERDZONE | pominięte | Odłożone: TTS Androida (limit bajtów, Markdown, mapowanie błędu), brak Android SDK; waga niska |
| CLI-16 | Klienci | niska | ODRZUCONE | — | Dotyczy niewydawanego apps/browser-extension; pakiet usunięty w ramach CLI-17 |
| CLI-17 | Klienci | niska | POTWIERDZONE | naprawione | P5 (d5e45d5): usunięto apps/browser-extension i wpisy w pnpm-workspace.yaml, pnpm-lock.yaml, wersja.sh, docs/design/README.md |
| CLI-18 | Klienci | niska | ODRZUCONE | — | Dotyczy niewydawanego apps/browser-extension (usunięty, CLI-17) |
| CLI-19 | Klienci | niska | POTWIERDZONE | naprawione | P3: zapomnijUrzadzenie propaguje błąd (odmowa Hello → „Nie odłączono — brak zgody.”); po odwołaniu magazyn.uniewaznij / Rust tozsamosc_uniewaznij bez Hello, tylko gdy rdzeń zwraca 403 E_DEVICE_REVOKED |
| CLI-20 | Klienci | niska | POTWIERDZONE | naprawione | P4 (324b93c): aktywnaKarta(oknoId) z windowId w oknie odłączonym; bez gestu panel podpowiada skrót/menu zamiast błędu; README poprawione |
| CLI-21 | Klienci | niska | POTWIERDZONE | naprawione | P4 (92597cb): licznik generacji wczytaj() (wiadomości i decyzje), disabled + aria-busy na Wyślij/Odrzuć, E_CONFLICT = odświeżenie listy |
| CLI-22 | Klienci | niska | ODRZUCONE | — | Modifier.clickable daje semantykę akcji; brak Role.Button to kosmetyka |
| KON-01 | Kontrakt | średnia | POTWIERDZONE | pominięte | Odłożone: wybór ścieżki przez właściciela (koperty w kontrakcie albo POST /api/telefon/zdarzenia + producent sms.send) i Kotlin bez SDK |
| KON-02 | Kontrakt | średnia | POTWIERDZONE | naprawione | P5 (a63adc3): test_sec_manifesty.py buduje manifesty apps/extension przez node (zbudujManifest chromium/firefox), asercje dostosowane; brak node = błąd na release |
| KON-03 | Kontrakt | niska | POTWIERDZONE | naprawione | P5 (d5e45d5): jak CLI-17; wektor crosscheck starego rozszerzenia przeniesiony do podpisy.json |
| KON-04 | Kontrakt | niska | POTWIERDZONE | naprawione | P5 (a63adc3): budzety_rozmiaru.sh szuka danaco-too-*.zip w apps/extension/out i artifacts/release bieżącej wersji; BUDZET_ZIP_ROZSZERZENIA=512000 w tools/release/lib.sh (jedno miejsce). Pokrywa się z JAK-04 |
| KON-05 | Kontrakt | niska | ODRZUCONE | — | Rdzeń ma własną linię wersji (udokumentowane), /api/zdrowie zwraca też sha |
| KON-06 | Kontrakt | średnia | POTWIERDZONE | naprawione | P5 (a63adc3): krok 3b fast (node --test apps/web, apps/extension, eksport tekstów), krok 6b full (tsc+vitest Windows, cargo test, gradle test z jawnym pominięciem); na release brak narzędzia = błąd |
| KON-07 | Kontrakt | średnia | POTWIERDZONE | naprawione | P5 (a63adc3): wymagaj() zgłasza AssertionError przy zmiennej =1 bez adaptera; krok E2E rozszerzenia przez Playwright z junit i liczeniem skipped |
| KON-08 | Kontrakt | niska | ODRZUCONE | — | Klient web rejestruje się jako browser i zatwierdza zadania jako zwykłą funkcję; critical nadal tylko full |
| KON-09 | Kontrakt | niska | ODRZUCONE | — | Trasy i wpisy DZIALANIA są w tym samym module importowanym bezwarunkowo |
| KON-10 | Kontrakt | średnia | POTWIERDZONE | pominięte | Odłożone: negocjacja wersji kontraktu wymaga polityki zgodności i skoordynowanego wydania klientów (w tym Androida) |
| KON-11 | Kontrakt | niska | POTWIERDZONE | naprawione | P5 (84988da): generate-tokens.mjs emituje kopie dla apps/web i apps/windows, rozszerzenie czyta z dist; check-freshness.sh porównuje kopie (brakujący --too-g-nexus uzupełniony) |
| KON-12 | Kontrakt | niska | POTWIERDZONE | naprawione | P5 (a63adc3): typescript 5.9.3 w devDependencies, engines.node >=22.18, .nvmrc, skrypt test pod Node 22; build-extension.sh uruchamia test i typecheck przed pack |
| KON-13 | Kontrakt | niska | POTWIERDZONE | naprawione | P5 (a136e8e): contracts/fixtures/podpisy.json + test_wektory_podpisow.py (Python) i wektory.test.ts (TS); reguła kanonizacji w contracts/fixtures/README.md. Rust i Kotlin czytają wektory w osobnej rundzie |
| KON-14 | Kontrakt | niska | POTWIERDZONE | naprawione | P5 (a63adc3): README i contracts/README odsyłają do contractVersion w contract.json; docstring mock_core.py poprawiony |
| JAK-01 | Jakość | średnia | POTWIERDZONE | naprawione | P5 (84988da): check-freshness.sh pomija __pycache__ i *.pyc, ustawia PYTHONDONTWRITEBYTECODE=1 |
| JAK-02 | Jakość | średnia | POTWIERDZONE | naprawione | P5 (a63adc3): ruff z .venv, potem `$PY -m ruff`, potem PATH; na release brak = błąd |
| JAK-03 | Jakość | średnia | POTWIERDZONE | naprawione | P5 (a63adc3): brak pliku wyniku / awaria skanera = STATUS=1, sys.exit(1) w heredocach; SEC11_WYMAGAJ=1 ustawia ladder release |
| JAK-04 | Jakość | niska | POTWIERDZONE | naprawione | P5 (a63adc3): to samo co KON-04 (ta sama poprawka) |
| JAK-05 | Jakość | niska | ODRZUCONE | — | Zamierzone, udokumentowane pominięcie na full; release wymaga klastra |
| JAK-06 | Jakość | niska | POTWIERDZONE | naprawione | P5 (a63adc3): stdout serwera próbnego do pliku tymczasowego czytanego po seek(0); test przechodzi na klastrze (kontrola) |
| JAK-07 | Jakość | niska | POTWIERDZONE | naprawione | P5 (a63adc3): .gitignore: *.egg-info/, .eggs/, .mypy_cache/ |
| JAK-08 | Jakość | niska | ODRZUCONE | — | set -euo pipefail przerywa skrypt przed find; brak splits, więc jeden APK |
| JAK-09 | Jakość | niska | POTWIERDZONE | naprawione | P5 (a63adc3): bash -n po wszystkich śledzonych *.sh i hakach (22 pliki), opcjonalny shellcheck |
| JAK-10 | Jakość | średnia | POTWIERDZONE | naprawione | P5 (a63adc3): secret-scan.sh z -z i core.quotepath=off, filtr dodanych wierszy; test regresji z plikiem „dostępy-żółć.txt” |
| JAK-11 | Jakość | niska | POTWIERDZONE | naprawione | P5 (a63adc3): runbook wydania wskazuje artifacts/test-runs/release/<sha>-*.log; README opisuje deploy/ jako zarezerwowany i tools/release jako skrypty wydania |
| JAK-12 | Jakość | średnia | POTWIERDZONE | naprawione | P5 (a63adc3): to samo co KON-02 (ta sama poprawka) |
| JAK-13 | Jakość | niska | ODRZUCONE | — | Druga część testu deterministyczna (sleep 0,2 s > okno 0,15 s); brak dowodu niestabilności |
| JAK-14 | Jakość | niska | POTWIERDZONE | naprawione | P5 (a63adc3): publish.sh przekazuje zdalnie jawną listę plików z sha256sum przed mv i czyści .*.nowy przed wysyłką |

## 4. Kontrola końcowa: co sprawdzono i co dopisano

Dla każdego z 60 ustaleń realizowanych w pakietach przeczytano scalony kod (diff względem `0a750f0`) pod kątem: czy poprawka odpowiada opisowi ustalenia, czy nic nie pominięto, czy nie wprowadza regresji w sąsiednim kodzie (np. wszyscy wywołujący `JobQueue.complete`/`fail` po zmianie sygnatury, działania `critical` objęte dekoratorem `trasa`, obsługa 401/4401 w każdym kliencie poza Androidem). Wynik: wszystkie poprawki pakietów są zgodne z planem. Odstępstwa zgłoszone przez pakiety uznano za zasadne:

- P1: brak `confirmation` przy twardym usunięciu pamięci daje `E_CONFIRMATION_REQUIRED` (istniejący kod kontraktu), a nie nowy kod błędu.
- P2: nadzorca `run_forever` z backoffem (część opcjonalna CORE-01) nie został dodany — awaria kończy demona kodem 1 i systemd go wznawia, co wystarcza.
- P3: `normalizujAdres` w TS (`apps/windows/src/lib/ustawienia.ts`) pozostał bez reguły „http tylko lokalnie” — reguła obowiązuje w Rust (`normalizuj_adres`), który jest jedynym miejscem zapisu adresu.

Poprawki dopisane przez kontrolę (osobne commity):

1. `9fc2225` **Audyt — kontrola: testy Windows po scaleniu P3 i P4.** Regresja między pakietami: P4 zmienił `budujPolecenie` (blok `DANE-ZEWNETRZNE`, SEC-11), a test pomocnika w `apps/windows/tests/ustawienia-rdzen.test.ts` (plik P3) nadal sprawdzał dawny format `<<<DANE` — po scaleniu padał. Dodatkowo podmiana ekranu parowania Windows (`apps/windows/src/platforma/ekran-parowanie.ts`) nie eksportowała `trybPoczatkowy` z oryginału (zaległość sprzed audytu wykryta przez `platforma.test.ts`). Po poprawce vitest `apps/windows`: 88/88.
2. `beb86dc` **Audyt — kontrola: E2E klienta webowego po CLI-08.** Kroki Playwright w `apps/web/tests/e2e/e2e.cjs` dodawały dostęp z formularza w czystej przeglądarce, co po CLI-08 jest zablokowane. Krok sprawdza teraz blokadę z objaśnieniem (przycisk wyłączony, brak formularza, brak żądania do atrapy), a listę, „Sprawdź” i „Odwołaj” testuje na wpisach zasianych w atrapie rdzenia (`/__atrapa/dostepy-zasiej`, jak zapisane z aplikacji Windows/Android). Playwright z przeglądarkami nie jest dostępny w kontenerze, więc scenariusz sprawdzono tylko składniowo i względem selektorów ekranu.

## 5. Wyniki testów

| Krok | Wynik |
|---|---|
| `PYTHON=.venv/bin/python tools/ladder.sh fast` | **zielony, 9/9 kroków** (255 testów Pythona, 124 testy apps/web, 39 testów apps/extension, teksty zgodne, kontrakt i tokeny świeże) |
| `PYTHON=.venv/bin/python tools/ladder.sh full` | **zielony, 11/11 kroków**; jawnie pominięte: krok 6 (klaster próbny — brak `initdb` w PATH i skryptu `klaster-probny.sh` z nexusa), `cargo test` (brak WebKitGTK dla Tauri), `gradle test` (brak Android SDK), shellcheck |
| `tests/integration/core` na własnym tymczasowym klastrze PostgreSQL 16 + pgvector 0.6 (poza repo, zamiast kroku 6) | **209 przeszło, 1 niepowodzenie**: `test_migracje::test_05` oczekuje pgvector 0.8, kontener ma 0.6 — różnica środowiska, identyczna w raportach P1 i P2; obejmuje nowe testy P1/P2 (odwołanie przez `too_revoke`, dzierżawa zadań, `mail.send` po timeoucie, migracja 0013 w górę i w dół, `test_serwer_proba`) |
| `tests/security`, `tests/contract`, `tests/e2e` (pytest bez bazy) | 27 przeszło, 79 pominiętych (części urządzeniowe), **7 niepowodzeń identycznych z commitem bazowym `0a750f0`**: manifest Androida (uprawnienia `TURN_SCREEN_ON`, `FOREGROUND_SERVICE_REMOTE_MESSAGING`, eksportowane komponenty), CSP Tauri (`unsafe-inline` w `style-src`), skan źródeł klientów SEC04/SEC12 (frazy o podwyższeniu uprawnień w tekstach interfejsu). Poza zakresem ustaleń audytu — patrz §7 |
| `apps/windows`: `tsc --noEmit` i `vitest run` (po `pnpm install --frozen-lockfile`) | tsc czysto; **88/88** (po poprawce `9fc2225`; przed nią 2 niepowodzenia) |
| `apps/web`: `tsc --noEmit` | czysto |
| Rust (`cargo test` w `apps/windows/src-tauri`) | nieuruchomione: skrzynka Tauri nie buduje się bez WebKitGTK; P3 skompilował moduły `podpis`, `ustawienia`, `przybornik`, `klucz`, `rdzen`, `teksty` osobno (28/28), `lib.rs` sprawdzony czytaniem |
| Kotlin (`gradle test`) | nieuruchomione: brak Android SDK; w tej rundzie nie zmieniano plików Kotlin |
| E2E Playwright (web, rozszerzenie) | nieuruchomione: brak przeglądarek Playwright w kontenerze |

## 6. Świadomie pominięte i dlaczego

| Id | Powód |
|---|---|
| SEC-04 | Osobny klucz potwierdzeń (P-256 w Keystore z `setUserAuthenticationRequired`, atestacja) wymaga ADR, migracji `devices.confirmation_public_key`, zmiany kontraktu parowania i kodu Androida — bez Android SDK nieweryfikowalne. P1 poprawił nieprawdziwy opis w `docs/design/dostepy.md` §3 (biometria jest dziś bramką UI, nie własnością klucza). |
| SEC-07 | Zmiana kontraktu `device.pair_start` (poziom docelowy kodu) i interfejsu wyboru w klientach, plus decyzja właściciela o weryfikacji atestacji; waga niska. |
| KON-10 | Negocjacja wersji kontraktu wymaga polityki zgodności i skoordynowanego wydania wszystkich klientów (w tym Androida); sama kontrola w rdzeniu odcięłaby zainstalowane aplikacje. |
| KON-01, CLI-02 | Niedokończona bramka SMS/połączeń: wybór ścieżki (koperty w kontrakcie albo `POST /api/telefon/zdarzenia` + producent `sms.send`) należy do właściciela, a przepięcie `DeviceCoordinator` to Kotlin bez SDK. |
| CLI-14, CLI-15 | Android (kolejka SMS, TTS): defekty niskiej wagi, CLI-14 uśpiony do czasu CLI-02; Kotlin nieweryfikowalny. |
| CLI-07, CLI-13 | Kod Win32 (`#[cfg(windows)]`: UI Automation, modyfikatory, formaty schowka, AppBar/ABN_*) — niebudowalny i nietestowalny w kontenerze Linux. |
| Części Android CLI-01/03/04/05 | Odpowiedniki `EventChannel`/`TooSession`, `CoreApi.historia`, `flushOutbox`, `Conversation.kt` — do osobnej rundy z Android SDK. |

## 7. Blokady i uwagi dla następnych kroków

- **Brak blokad scalenia.** Drzewo jest na `danaco/happy-thompson-rem8n5`, wszystkie pakiety scalone, `git status` czysty (poza nieśledzonym `*.egg-info`, teraz ignorowanym przez `.gitignore`). Nic nie wypchnięto.
- **Bramka `ladder release` pozostanie czerwona** z powodu 7 niepowodzeń w `tests/security` istniejących przed audytem (manifest Androida, CSP Tauri, skan fraz w źródłach klientów). Nie były to ustalenia audytu; wymagają osobnej decyzji (uzupełnienie list dozwolonych w testach albo zmiany w manifestach/CSP).
- **Krok 6 drabiny `full`** wymaga skryptu klastra próbnego z nexusa; w kontenerze zastąpiono go własnym klastrem (wynik wyżej). Test `test_05` migracji należy uruchamiać z pgvector 0.8 (nexus).
- **Poza repozytorium** (danaco-config): limity ciała w Caddy i `limit_concurrency` uvicorn (SEC-09), `TimeoutStopSec ≥ 40 s` jednostki workera (CORE-05).
- **Wymagające kompilacji na docelowej maszynie:** `apps/windows/src-tauri/src/lib.rs` (nowe polecenia `podpisz_potwierdzenie`, `tozsamosc_uniewaznij`, `ustaw_adres_rdzenia` z Hello) — `cargo test --lib` na maszynie z Tauri/WebView2 przed wydaniem Windows.
- **Do następnej rundy** (z Android SDK): odłożone ustalenia z §6 oraz odczyt wektorów `contracts/fixtures/podpisy.json` w testach Rust i Kotlin (KON-13).
