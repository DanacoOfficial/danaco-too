# Kanał: WebSocket + SSE/HTTP

Status: przyjęta (rekomendacja planu, PC1 §C2). Data: 2026-10-14. Podpisano: Danaco Official.

## Kontekst

Strumienie odpowiedzi modelu, zdarzenia postępu agentów, audio; telefony tracą sieć; usługa tła MV3 bywa wstrzymywana.

## Decyzja

Dwa gniazda WebSocket na aktywnego klienta: sterowanie (koperta JSON) i audio (ramki binarne, własna polityka przeciwciśnienia). Zapas i rozszerzenie: `POST /v1/commands` z kluczem idempotencji oraz `GET /v1/events` (SSE). Wznowienie: klient pamięta ostatni `seq` i wysyła `resume_from`; rdzeń odsyła ogon bufora albo `E_RESUME_GAP` i pełne przeładowanie stanu. Heartbeat co 10 s, zamknięcie po dwóch nieodebranych. Kolejka wychodząca z twardym limitem 256; komunikaty sesji i decyzji nigdy nie są odrzucane. Caddy: `reverse_proxy 127.0.0.1:18481` z `flush_interval -1`, limit treści 2 MB.

## Skutki

- Koperta wersji 0 zawiera pola `type`, `id`, `sessionId`, `payload`, `status`, `timestamp`; pola `seq`, `correlation_id` i kanał dojdą w kontrakcie 0.2 (faza „rdzeń”).
- Sposób wybudzania telefonu bez gniazda (UnifiedPush albo własne odpytywanie) wymaga decyzji.
