# Pamięć: PostgreSQL 18 + pgvector

Status: przyjęta (rekomendacja planu architektury `PC1-architektura.md` §C2). Data: 2026-10-14. Podpisano: Danaco Official.

## Kontekst

Pamięć osobista rzędu 10⁵–10⁶ wpisów, transakcje z rejestrem, kolejką i dziennikiem, wyszukiwanie hybrydowe. Opcje: PostgreSQL 18 + pgvector 0.8.1 (osobny klaster `danaco-too-database`) albo Qdrant (instancja serwera z jednym kluczem API współdzielonym z LEX).

## Decyzja

PostgreSQL 18 + pgvector, osobny klaster, rola aplikacji tylko przez gniazdo (wzorzec `danaco-lex-baza`). Tabela `memory_items` (`kind`, `source`, `confidence`, `retention_class`, `embedding_model`, `embedding vector`, `deleted_at`); twarde usunięcie na polecenie z wpisem w dzienniku. Osadzenia lokalnie na CPU serwera (kandydat: polskie osadzenia i `bge-m3`). Zapas: Qdrant z własną kolekcją i kluczem JWT.

## Skutki

- Schemat bazowy: `databases/too/schema/` (faza „szkielet repozytorium”), bez uruchamiania bazy; wymiar wektora (1024) zależy od wybranego modelu.
- Rozszerzenie zbudowane na nexusie trzeba przenieść i sprawdzić zgodność binarną z PG 18 serwera.
- Kolumna `embedding_model` umożliwia ponowne osadzenie po zmianie modelu.
