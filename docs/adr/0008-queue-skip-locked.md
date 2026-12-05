<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0008-queue-skip-locked.md -->
<!-- Responsibility:   Documents 0008-queue-skip-locked.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-8 — Kolejka zadań: PostgreSQL `SKIP LOCKED`

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Wolumen osobisty (setki zadań na dobę). Opcje: `FOR UPDATE SKIP LOCKED` + `LISTEN/NOTIFY` w PostgreSQL albo nowa instancja Valkey.

## Decyzja

Kolejka w PostgreSQL: tabele `jobs` (`kind`, `payload`, `run_at`, `attempts`, `max_attempts`, `locked_by`, `state`) i `outbox` (wysyłka z opóźnieniem). Ponowienia z narastającym odstępem, lista odłożonych po wyczerpaniu prób.

## Skutki

- Jedna baza, spójność transakcyjna z rejestrem i dziennikiem, brak nowej usługi.
- Brak gotowego monitora kolejki (zwykłe zapytanie SQL).
- Osobna kolejka (Valkey) nie jest używana.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
