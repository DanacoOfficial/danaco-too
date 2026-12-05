<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0006-websocket-sse-channel.md -->
<!-- Responsibility:   Documents 0006-websocket-sse-channel.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-6 — Kanał: WebSocket + SSE/HTTP

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Strumienie odpowiedzi modelu, zdarzenia postępu agentów, audio; telefony tracą sieć; usługa tła MV3 bywa wstrzymywana.

## Decyzja

Dwa gniazda WebSocket na aktywnego klienta: sterowanie (koperta JSON) i audio (ramki binarne, własna polityka przeciwciśnienia). Zapas i rozszerzenie: `POST /v1/commands` z kluczem idempotencji oraz `GET /v1/events` (SSE). Wznowienie: klient pamięta ostatni `seq` i wysyła `resume_from`; rdzeń odsyła ogon bufora albo `E_RESUME_GAP` i pełne przeładowanie stanu. Heartbeat co 10 s, zamknięcie po dwóch nieodebranych. Kolejka wychodząca z twardym limitem 256; komunikaty sesji i decyzji nigdy nie są odrzucane. Caddy: `reverse_proxy 127.0.0.1:18481` z `flush_interval -1`, limit treści 2 MB.

## Skutki

- Koperta zawiera pola `type`, `id`, `sessionId`, `payload`, `status`, `timestamp`, `seq`, `correlation_id`; kanał jest opisany w kontrakcie (`contracts/schemas/contract.json`).
- Sposób wybudzania telefonu bez gniazda (UnifiedPush albo własne odpytywanie) wymaga decyzji.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
