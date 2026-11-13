# Serwer rdzenia

Status: przyjęta (rekomendacja planu, PC1 §C2). Data: 2026-10-14. Podpisano: Danaco Official.

## Kontekst

Opcje: danaco-server (346 GB wolnego, poczta i kalendarz Danaco Official, brama Code CLI, panel diagnostic) albo danaco-nexus (144 GB wolnego, 92 % zajętości, tylko poczta dla domen Nexusa).

## Decyzja

Rdzeń działa na danaco-server. Powód decydujący: poczta i kalendarz Danaco Official są na tym serwerze, a zapis na nexusie przy 92 % zajętości ryzykuje przerwanie bazy. Nexus pozostaje miejscem budowy i testów Androida i Windows (programy `danaco-programs`).

## Skutki

- Baza Too wymaga własnego zadania kopii (kopie serwera jako całość bywają zawodne).
- Zależności instalowane na nexusie; na danaco-server nie ma `pip`, `pytest` ani `ensurepip` (wniosek z fazy „szkielet repozytorium”: produkcyjne uruchomienie rdzenia wymaga `python3-venv`/`pip` albo kół zależności w katalogu projektu).
