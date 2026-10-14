# ADR-14 — Ścieżka dostępu do modelu

Status: przyjęta (rekomendacja planu, PC1 §C2). Data: 2026-10-14. Podpisano: Danaco Official.

## Kontekst

Opcje: A — bezpośrednie wywołania API przez bramę `127.0.0.1:18480` (najniższe opóźnienie, ale dopuszczalność tokenu konta poza Code CLI niezbadana); B — procesy Code CLI bez narzędzi w trybie wsadowym lub strumieniowym (zgodne z obsługiwanym klientem); C — hybryda.

## Decyzja

Hybryda (C): zaczynamy od B — miejsca konfiguracji `danaco-too/{voice,classifier,drafter}` z pustą listą narzędzi, rozgrzany proces na rozmowę głosową, jednorazowy proces na każdą treść zewnętrzną. A wyłącznie po pozytywnym wyniku badania warunków i pomiaru czasu do pierwszego tokenu. W obu wariantach model nie ma narzędzi w wywołaniach na treści zewnętrznej; dowód: zdarzenie inicjalizacji sesji zawiera pustą listę narzędzi.

## Skutki

- Atrapa `mock-model` (`tests/integration/mocks`) odtwarza strumień JSON takiego procesu, w tym pustą listę narzędzi i scenariusz `tool_use` do testu SEC02.
- Koszt i `modelUsage` pochodzą ze zdarzenia wyniku.
- Czas startu procesu do zmierzenia w C1.
