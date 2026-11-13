# ADR-13 — Serwer rdzenia

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Rdzeń Too korzysta z poczty Danaco Official, bramy API Code CLI, panelu diagnostycznego oraz programów budowy klientów (Android, Windows); serwer poczty, brama i panel działają na danaco-nexus.

## Decyzja

Rdzeń, worker, baza PostgreSQL 18 z pgvector, retencja danych i usługa osadzeń działają na danaco-nexus (`danaco-too.service`, `danaco-too-worker.service`, `danaco-too-postgresql.service`, `danaco-too-retention.timer`, `danaco-too-embedding.service`) na koncie `danaco-too-embedding-api`. Ścieżki: `/danaco-nexus/danaco-projects/danaco-too/environments/production`. Witrynę i pliki wydań serwuje Caddy Nexusa. Opis jednostek i kont: `/danaco-nexus/danaco-projects/danaco-too/README.md`.

## Skutki

- Baza Too jest objęta kopią zapasową serwera (Veeam) oraz własną retencją danych.
- Środowisko Pythona rdzenia leży poza projektem (`/danaco-nexus/danaco-services/runtimes/venv-too/app`); wydania rdzenia i workera są w `environments/production/releases` (dowiązanie `current`).
- Budowa i testy klientów odbywają się na tym samym serwerze (programy `danaco-programs`).
