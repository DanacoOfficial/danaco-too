<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0013-core-server-danaco-server.md -->
<!-- Responsibility:   Documents 0013-core-server-danaco-server.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-13 — Serwer rdzenia

Status: obowiązująca. Podpisano: Danaco Official.

> Aktualizacja 4.12.2026: układ wydań zmienił się po przejściu na program `danaco-release`. Wydania leżą w
> `releases/<element>/`, a etapy wskazują je dowiązaniami `environments/<etap>/<element>/current` i `previous`
> (opis: `/danaco-nexus/danaco-projects/danaco-too/README.md`). Sama decyzja o serwerze rdzenia się nie zmieniła.

## Kontekst

Rdzeń Too korzysta z poczty Danaco Official, bramy API Code CLI, panelu diagnostycznego oraz programów budowy klientów (Android, Windows); serwer poczty, brama i panel działają na danaco-nexus.

## Decyzja

Rdzeń, worker, baza PostgreSQL 18 z pgvector, retencja danych i usługa osadzeń działają na danaco-nexus (`danaco-too.service`, `danaco-too-worker.service`, `danaco-too-postgresql.service`, `danaco-too-retention.timer`, `danaco-too-embedding.service`) na koncie `danaco-too-embedding-api`. Ścieżki: `/danaco-nexus/danaco-projects/danaco-too/environments/production`. Witrynę i pliki wydań serwuje Caddy Nexusa. Opis jednostek i kont: `/danaco-nexus/danaco-projects/danaco-too/README.md`.

## Skutki

- Baza Too jest objęta kopią zapasową serwera (Veeam) oraz własną retencją danych.
- Środowisko Pythona rdzenia leży poza projektem (`/danaco-nexus/danaco-services/runtimes/venv-too/app`); wydania rdzenia i workera są w `releases/server/`, a produkcja wskazuje je dowiązaniem `environments/production/server/current`.
- Budowa i testy klientów odbywają się na tym samym serwerze (programy `danaco-programs`).

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
