# Rdzeń — model, głos, pamięć, agenci (faza „moduły rdzenia: model, głos, pamięć i agenci”)

Dokument uruchomieniowy fazy „moduły rdzenia: model, głos, pamięć i agenci” (`services/core`). Podpisano: Danaco Official. Wszystkie wartości sekretów pozostają w plikach 0600 poza repozytorium.

## 1. Droga do modelu (decyzja „Ścieżka dostępu do modelu”, wariant B)

Rdzeń nie woła API modelu. Dla miejsca `danaco-too/voice` (`model_place`) uruchamia proces Code CLI **bez narzędzi** i czyta jego strumień JSON (`CodeCliModelGate`). Połączenie z dostawcą modelu zapewnia brama `danaco-code-cli-brama` (127.0.0.1:18480, konto programu `danaco-code-cli-brama`, jednostka z `danaco-config/danaco-server-config/code-cli-brama/`): silnik sesji dostaje `ANTHROPIC_BASE_URL=http://127.0.0.1:18480` i atrapę tokenu, brama wybiera konto modelu (`danaco-model-accounts pick`, rotacja po 401/403/429). Rdzeń nie widzi ani tokenu, ani adresu dostawcy.

Wzorzec wywołania (jak e-kancelaria, Lynx, eadmin-core): `danaco-code-cli command danaco-too/voice` zwraca JSON (`program`, `argumenty`, `zmienne`, `jednostka`); rdzeń dopisuje flagi strumienia (`--print --output-format stream-json --include-partial-messages --verbose`, `--resume <sesja>`) i uruchamia proces kontem rdzenia (grupa `danaco-code-cli`). Zmienne w środowisku procesu ograniczone do `PATH HOME USER LANG LC_ALL` plus zmienne miejsca; wartości zaczynające się od `<` są pomijane.

| Element | Zachowanie |
|---|---|
| strumień | `chat.chunk` (z `seq`) do WS/SSE klienta, `chat.end` (`complete` / `interrupted` / `failed`) |
| limit czasu | `model_timeout_s` (120 s) — przekroczenie = `E_MODEL_UNAVAILABLE`, proces zabity |
| przerwanie | `POST /api/rozmowy/{id}/przerwij` — zadanie tury jest anulowane, proces modelu zabity, wiadomość asystenta ze statusem `interrupted`, `chat.end` z powodem `interrupted`, wpis audytu `model.call` = `interrupted` |
| koszt | zdarzenie `result` procesu → `model_usage` (tokeny, cache, `total_cost_usd`); agregat `GET /api/koszt?dni=30` |
| polityka | pusta lista `tools` w zdarzeniu `init` (inaczej proces zabity, `ModelPolicyError`); `tool_use` w odpowiedzi odrzucane |
| pamięć | po zakończonej turze wpis `short_term` (źródło `conversation`, z osadzeniem, wpis audytu `memory.capture`); wyłączenie: `DANACO_TOO_MEMORY_CAPTURE_TURNS=false` |

Uruchomienie produkcyjne wymaga założonego konta programu `danaco-too` (grupa `danaco-code-cli`) i miejsca `danaco-too/voice` w `danaco-config` — **dowód z prawdziwym modelem: do wykonania w sesji z kontem** (testy używają `tests/integration/mocks/mock_model.py`).

## 2. Pamięć i osadzenia (decyzja „osadzenia liczone lokalnie na CPU, treść nie opuszcza infrastruktury”)

Wektory 1024 (HNSW, `vector_cosine_ops`) liczy lokalna usługa osadzeń na CPU. Programy katalogu (`osadzenia-pl` — MMLW, `python-wiedza` — bge-m3) istnieją **tylko na danaco-nexus**, a każde wywołanie `osadzenia-pl` ładuje model ok. 10 s, więc rdzeń używa stałej usługi HTTP `tools/embedding-server.py` (protokół zgodny z OpenAI, `HttpEmbedder`).

```bash
# danaco-nexus: usługa z modelem bge-m3 (CPU)
OMP_NUM_THREADS=8 nice -n 10 python-wiedza tools/embedding-server.py \
    --model /danaco-nexus/danaco-programs/modele/tekst/bge-m3 --name bge-m3 --host <adres-prywatny> --port 18482
# rdzeń (environment.env)
DANACO_TOO_EMBEDDER=http
DANACO_TOO_EMBEDDING_URL=http://<adres-prywatny>:18482/v1/embeddings
DANACO_TOO_EMBEDDING_MODEL=bge-m3
DANACO_TOO_VECTOR_DIM=1024
```

Na danaco-server nic się nie instaluje; usługa działa na nexusie (jednostka systemd użytkownika albo `nohup`), nasłuch tylko w sieci prywatnej. Tryb próbny bez modelu: `--mock` (wektory haszujące) albo `DANACO_TOO_EMBEDDER=hash`. **Jakość semantyczna prawdziwego bge-m3 — do dowodu z żywą usługą** (testy używają atrapy; polecenie `osadzenia-pl` zweryfikowano w katalogu, nie w tym repozytorium).

Wpisy mają `embedding_model`; wyszukiwanie porównuje tylko wektory tego samego modelu (zmiana modelu = ponowne osadzenie).

### Przegląd pamięci długoterminowej co 90 dni

Zadanie `memory.review` (worker produkcyjny `danaco_too_worker`; `python -m danaco_too.worker` służy tylko do diagnostyki i nie powinien działać równolegle z demonem, bo rodzaje zadań się nakładają): sprawdza codziennie (samo planuje następne uruchomienie za 24 h; klucze naprzemienne `memory.review.0/1`), czy są wpisy `long_term` bez zmiany od `retention_long_term_review_days` (90). Gdy są, a w ostatnich 90 dniach nie było powiadomienia: `NOTIFY too_events` → rdzeń publikuje `notify.created` (`kind=memory`) i zapisuje audyt `memory.review`. Nic nie jest usuwane. Łańcuch jest samoleczący: planista demona co dobę (i przy starcie) wywołuje `zaplanuj_przeglad`, który dodaje zadanie, gdy żadne nie czeka; błąd planowania (inny niż konflikt klucza) kończy zadanie ponowieniem, a nie cichym zgubieniem łańcucha. Klient: `GET /api/pamiec/przeglad`, `POST /api/pamiec/{id}/potwierdz` (odnawia termin), `PUT`/`DELETE /api/pamiec/{id}`.

## 3. Głos (decyzja „Głos: STT/TTS Google Cloud przez rdzeń”)

Rozpoznawanie (`POST /api/glos/rozpoznaj?kodek=OGG_OPUS|WEBM_OPUS|LINEAR16&czestotliwosc=…`, ciało = strumień audio, pl-PL) i synteza (`POST /api/glos/mow` → `audio` Ogg/Opus w base64) przez REST Google z kluczem API. REST `speech:recognize` jest synchroniczny: PCM dzielone na okna 55 s, kodeki Opus muszą mieścić się w jednym żądaniu (do ok. 1 min, 10 MB). Synteza: do 4800 bajtów tekstu.

Klucz (decyzja „istniejący klucz Google”): istniejący klucz Google (`api/google-api.key`) administrator zapisuje jako `/etc/danaco/secrets/danaco-too/google-speech.json` (`{"apiKey": "…"}`, 0600, właściciel konto rdzenia; wartość nie jest nigdzie wypisywana). Włączenie: `DANACO_TOO_SPEECH_MODE=google` (domyślnie `off` → `E_VOICE_UNAVAILABLE`). Klucz idzie w nagłówku `X-Goog-Api-Key`, komunikaty błędów zawierają wyłącznie kod odpowiedzi; audyt zapisuje kodek, rozmiar i liczbę znaków, nigdy treść. Wymaga włączonych w projekcie Google API Cloud Speech-to-Text i Cloud Text-to-Speech oraz braku ograniczenia klucza uniemożliwiającego ruch z serwera — **dowód z prawdziwą usługą: do wykonania po zapisaniu pliku klucza** (testy: atrapa HTTP i `FakeSpeech`).

## 4. Orkiestracja agentów i decyzje

- Lista zleceń: `GET /api/zlecenia` (odczyt `work-orders/*.json`), agenci sesji: `GET /api/agenci?sesja=…`, start `POST /api/agenci`, wiadomość `POST /api/agenci/{sesja}/{nr}/wiadomosc`, stop `…/zatrzymaj`, stan `GET /api/agenci/{sesja}/{nr}`.
- Decyzje (decyzja „rozstrzyganie decyzji wyłącznie w sesji”, wersja 1): `GET /api/decyzje` + powiadomienie `decisions.pending`; rozstrzyga Danaco Official w sesji — `POST /api/decyzje/{id}/pokaz-w-sesji` zwraca instrukcję „Pokaż w sesji” (bez rozstrzygania z aplikacji).
- Adapter `BackgroundAgentsAdapter` importuje `agenci_w_tle.py` z `agents_module_dir` (domyślnie `danaco-config/danaco-mcp-programs-config`) i wywołuje `uruchom/wynik/wiadomosc/zatrzymaj/agenci_sesji`. Prawdziwe uruchomienie agenta wymaga sesji Code CLI konta, które ma wpis w `agenci.json`, i `DANACO_TOO_AGENTS_MODE=background`; bez tego rdzeń zwraca `E_AGENT_UNAVAILABLE`. **Dowód z żywym agentem: do wykonania w sesji z kontem** (testy: `MockAgentow`).

## 5. Dziennik audytowy

Każda trasa zapisuje wpis (kto, co, kiedy, skutek; parametry zredagowane, bez treści): nowe działania `chat.cancel`, `usage.summary`, `memory.review_list`, `memory.review_confirm`, `agents.list`, `voice.stt`, `voice.tts`, a systemowe `memory.capture` i `memory.review`. Odmowy i błędy też trafiają do dziennika (`denied:*`, `error:*`).
