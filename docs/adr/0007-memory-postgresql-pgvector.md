<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0007-memory-postgresql-pgvector.md -->
<!-- Responsibility:   Documents 0007-memory-postgresql-pgvector.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-7 — Pamięć: PostgreSQL 18 + pgvector

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Pamięć osobista rzędu 10⁵–10⁶ wpisów, transakcje z rejestrem, kolejką i dziennikiem, wyszukiwanie hybrydowe. Opcje: PostgreSQL 18 + pgvector 0.8.1 (osobny klaster `danaco-too-database`) albo Qdrant (instancja serwera z jednym kluczem API współdzielonym z LEX).

## Decyzja

PostgreSQL 18 + pgvector, osobny klaster, rola aplikacji tylko przez gniazdo (wzorzec `danaco-lex-database`). Tabela `memory_items` (`kind`, `source`, `confidence`, `retention_class`, `embedding_model`, `embedding vector`, `deleted_at`); twarde usunięcie na polecenie z wpisem w dzienniku. Osadzenia lokalnie na CPU serwera (kandydat: polskie osadzenia i `bge-m3`). Zapas: Qdrant z własną kolekcją i kluczem JWT.

## Skutki

- Schemat bazy: migracje w `databases/migrations/`; wymiar wektora (1024) zależy od wybranego modelu.
- Rozszerzenie zbudowane na nexusie trzeba przenieść i sprawdzić zgodność binarną z PG 18 serwera.
- Kolumna `embedding_model` umożliwia ponowne osadzenie po zmianie modelu.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
