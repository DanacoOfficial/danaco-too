# Rdzeń: język i stos

Status: przyjęta (rekomendacja planu, PC1 §C2); odstępstwo wykonawcze opisane niżej. Data: 2026-10-14. Podpisano: Danaco Official.

## Kontekst

Rdzeń wywołuje `agenci_w_tle` i `model_accounts` (moduły Pythona), współpracuje z hookami, bramą i panelem (też Python), obsługuje strumienie audio i SSE. Opcje: Python 3.13, Go (jak Console), Node/TypeScript.

## Decyzja

Python, ASGI: Starlette + uvicorn (WebSocket i SSE), `psycopg` 3 (pula asynchroniczna), `pydantic` v2 (modele z kontraktu w fazach późniejszych), `httpx` (brama, JMAP, CalDAV), klienci `google-cloud-speech` i `google-cloud-texttospeech`. Bez stanu trwałego w procesie: rozmowy, kolejka, odblokowania i dziennik w PostgreSQL. Jeden proces API; worker jako osobna jednostka, komunikacja przez `LISTEN/NOTIFY`. Interpreter w środowisku wirtualnym dołączonym do wydania; jednostka systemd wskazuje pełną ścieżkę.

## Skutki

- Nie ma drugiej implementacji agentów; dodanie konta `danaco-too` do `agenci.json` jest warunkiem integracji.
- Ryzyko: zależności natywne (gRPC Google) i wersja interpretera serwera.
- Odstępstwo wykonawcze fazy „szkielet repozytorium”: plan zakładał Pythona 3.13, a na danaco-server jest 3.14.4; rdzeń deklaruje `requires-python >= 3.13` i jest budowany oraz testowany na dostępnych interpreterach.
