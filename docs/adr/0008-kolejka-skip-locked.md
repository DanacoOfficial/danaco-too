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
