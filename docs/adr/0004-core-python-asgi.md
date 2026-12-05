<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0004-core-python-asgi.md -->
<!-- Responsibility:   Documents 0004-core-python-asgi.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-4 — Rdzeń: język i stos

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Rdzeń wywołuje `agenci_w_tle` i `model_accounts` (moduły Pythona), współpracuje z hookami, bramą i panelem (też Python), obsługuje strumienie audio i SSE. Opcje: Python 3.13, Go (jak Console), Node/TypeScript.

## Decyzja

Python, ASGI: Starlette + uvicorn (WebSocket i SSE), `psycopg` 3 (pula asynchroniczna), `pydantic` v2, `httpx` (brama, JMAP, CalDAV), klienci `google-cloud-speech` i `google-cloud-texttospeech`. Bez stanu trwałego w procesie: rozmowy, kolejka, odblokowania i dziennik w PostgreSQL. Jeden proces API; worker jako osobna jednostka, komunikacja przez `LISTEN/NOTIFY`. Interpreter w środowisku wirtualnym dołączonym do wydania; jednostka systemd wskazuje pełną ścieżkę.

## Skutki

- Nie ma drugiej implementacji agentów; dodanie konta `danaco-too` do `agents.json` jest warunkiem integracji.
- Ryzyko: zależności natywne (gRPC Google) i wersja interpretera serwera.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
