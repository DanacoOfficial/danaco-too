# ADR-4 — Rdzeń: język i stos

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Rdzeń wywołuje `agenci_w_tle` i `model_accounts` (moduły Pythona), współpracuje z hookami, bramą i panelem (też Python), obsługuje strumienie audio i SSE. Opcje: Python 3.13, Go (jak Console), Node/TypeScript.

## Decyzja

Python, ASGI: Starlette + uvicorn (WebSocket i SSE), `psycopg` 3 (pula asynchroniczna), `pydantic` v2, `httpx` (brama, JMAP, CalDAV), klienci `google-cloud-speech` i `google-cloud-texttospeech`. Bez stanu trwałego w procesie: rozmowy, kolejka, odblokowania i dziennik w PostgreSQL. Jeden proces API; worker jako osobna jednostka, komunikacja przez `LISTEN/NOTIFY`. Interpreter w środowisku wirtualnym dołączonym do wydania; jednostka systemd wskazuje pełną ścieżkę.

## Skutki

- Nie ma drugiej implementacji agentów; dodanie konta `danaco-too` do `agenci.json` jest warunkiem integracji.
- Ryzyko: zależności natywne (gRPC Google) i wersja interpretera serwera.
