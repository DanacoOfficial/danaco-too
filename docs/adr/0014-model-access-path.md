<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0014-model-access-path.md -->
<!-- Responsibility:   Documents 0014-model-access-path.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-14 — Ścieżka dostępu do modelu

Status: obowiązująca. Podpisano: Danaco Official.

> Aktualizacja (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”): część „pusta lista narzędzi” nie obowiązuje w turach Danaco Official. W turze
> rozpoczętej poleceniem Danaco Official model ma narzędzia i je wywołuje, a rdzeń je wykonuje (pętla w `conversation.py`).
> Pusta lista narzędzi i odrzucanie `tool_use` pozostają w mocy wyłącznie dla tur bez polecenia Danaco Official
> (automatyczne przetwarzanie treści osób trzecich: klasyfikator, szkice). Rozróżnienie jest po POCHODZENIU tury.

## Kontekst

Opcje: A — bezpośrednie wywołania API przez bramę `127.0.0.1:18480` (najniższe opóźnienie, ale dopuszczalność tokenu konta poza Code CLI niezbadana); B — procesy Code CLI bez narzędzi w trybie wsadowym lub strumieniowym (zgodne z obsługiwanym klientem); C — hybryda.

## Decyzja

Hybryda (C): zaczynamy od B — miejsca konfiguracji `danaco-too/{voice,classifier,drafter}` z pustą listą narzędzi, rozgrzany proces na rozmowę głosową, jednorazowy proces na każdą treść zewnętrzną. A wyłącznie po pozytywnym wyniku badania warunków i pomiaru czasu do pierwszego tokenu. W obu wariantach model nie ma narzędzi w wywołaniach na treści zewnętrznej; dowód: zdarzenie inicjalizacji sesji zawiera pustą listę narzędzi.

## Skutki

- Mock `mock-model` (`tests/integration/mocks`) odtwarza strumień JSON takiego procesu, w tym pustą listę narzędzi i scenariusz `tool_use` do testu zasad niezależnych od modelu.
- Koszt i `modelUsage` pochodzą ze zdarzenia wyniku.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
