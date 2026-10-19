# Danaco Too

Osobisty asystent Danaco Official: aplikacje Android i Windows, rozszerzenie przeglądarki oraz rdzeń (API, WebSocket, polityka autonomii, pamięć, kolejka, dziennik audytowy).

## Metryka dokumentu

| Pole | Wartość |
|---|---|
| Dokument | README repozytorium `danaco-too` |
| Wersja dokumentu | 0.3 (fazy C1–C8 planu) |
| Data | 2026-10-14 |
| Właściciel | Danaco Official |
| Status | rdzeń (API, WebSocket/SSE, pamięć, kolejka, urządzenia, dostępy, audyt; kontrakt — wersja: pole `contractVersion` w `contracts/contract.json`; zob. [services/core/README.md](services/core/README.md)), klient webowy, aplikacje Android i Windows oraz rozszerzenie przeglądarki zbudowane i sprawdzone; wydania testowe 0.1.x w `/releases`; wygląd w trakcie zatwierdzania |
| Plan | PC1 §C8 (układ), PC3 §T1–T2 (fazy i testy) |
| Repozytorium | GitHub `DanacoGroup/danaco-too` (prywatne), gałąź `main` |

Docelowa lokalizacja na serwerze: `/danaco-server/danaco-projects/danaco-too/repository` (katalog projektu tworzy koordynator).

## Układ

```
apps/{web,android,windows,extension}       klienty (przeglądarka, Kotlin+Compose, Tauri 2, MV3)
services/{core,worker}             rdzeń i worker (Python, Starlette + uvicorn)
contracts/                         contract.json (jedyne źródło), design-tokens.json, generate/, fixtures/
packages/{typescript,kotlin,python} wytwory generatorów i biblioteki współdzielone
databases/too/{schema,migrations,seeds}  PostgreSQL 18 + pgvector
deploy/                            zarezerwowany i pusty (konfiguracja wdrożenia: repozytorium danaco-config); skrypty wydania: tools/release
tests/{contract,integration,security,e2e,performance}
tools/                             ladder.sh, generatory, kontrola sekretów
docs/{architecture,adr,runbooks,releases}
```

## Szybki start

```bash
git config core.hooksPath .githooks     # hook pre-commit: kontrola sekretów + ladder fast
tools/ladder.sh fast                    # składnia, lint, testy jednostkowe, świeżość kontraktu
tools/ladder.sh full                    # + testy integracyjne
node contracts/generate/generate.mjs    # regeneracja typów kontraktu
node tools/generate-tokens.mjs          # regeneracja tokenów wyglądu
```

Rdzeń lokalnie: [docs/runbooks/uruchomienie-rdzenia-lokalnie.md](docs/runbooks/uruchomienie-rdzenia-lokalnie.md). Kontrakt: [docs/runbooks/regeneracja-kontraktu.md](docs/runbooks/regeneracja-kontraktu.md). Architektura i decyzje: [docs/architecture/przeglad.md](docs/architecture/przeglad.md), [docs/adr/](docs/adr/).

## Zasady

- Wytwory generatorów (`packages/*/contract`, `contract.rs`, `design-tokens`) nie są edytowane ręcznie.
- Sekretów nie ma w repozytorium; hook `pre-commit` odrzuca wzorce kluczy i tokenów.
- Interfejs i dokumentacja po polsku, identyfikatory kodu po angielsku.
