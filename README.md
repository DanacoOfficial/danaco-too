<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
  <img src=".github/assets/banner.png" alt="Danaco Too" width="100%">
</picture>
</p>

> **About.** Danaco Too: personal assistant of Danaco Official — Android, Windows, browser extension and core. Part of [Danaco Official](https://github.com/DanacoOfficial), owned by Danaco Holding Group sp. z o.o. The documentation below is written in Polish.

# Danaco Too

Osobisty asystent Danaco Official: aplikacje Android i Windows, rozszerzenie przeglądarki oraz rdzeń (API, WebSocket, polityka autonomii, pamięć, kolejka, dziennik audytowy).

## Metryka dokumentu

| Pole | Wartość |
|---|---|
| Dokument | README repozytorium `danaco-too` |
| Właściciel | Danaco Official |
| Zakres | rdzeń (API, WebSocket/SSE, pamięć, kolejka, urządzenia, dostępy, audyt; kontrakt — wersja: pole `contractVersion` w `contracts/contract.json`; zob. [services/core/README.md](services/core/README.md)), klient webowy, aplikacje Android i Windows oraz rozszerzenie przeglądarki; wydania w `https://too.danaco-group.pl/releases/` |
| Repozytorium | GitHub `DanacoGroup/danaco-too` (prywatne), gałąź `main` |

Lokalizacja na serwerze danaco-nexus: `/danaco-nexus/danaco-projects/danaco-too/repository`.

## Układ

```
apps/{web,android,windows,extension}       klienty (przeglądarka, Kotlin+Compose, Tauri 2, MV3)
services/{core,worker}             rdzeń i worker (Python, Starlette + uvicorn)
contracts/                         contract.json (jedyne źródło), design-tokens.json, generate/, fixtures/
packages/{typescript,kotlin,python} wytwory generatorów i biblioteki współdzielone
databases/too/migrations           PostgreSQL 18 + pgvector (schemat wyłącznie w migracjach)
tests/{contract,integration,security,e2e,performance}
tools/                             ladder.sh, generatory, kontrola sekretów, skrypty wydania (tools/release)
design/{brand,mockups,screenshots} znak, ikony i animacje marki, makiety HTML (/makiety/), zrzuty
deploy/                            przepis wydań danaco-release (release.conf, build-web, build-design, activate-server)
docs/{architecture,adr,runbooks}
```

## Szybki start

```bash
git config core.hooksPath .githooks     # hook pre-commit: kontrola sekretów + ladder fast
tools/setup-venv.sh                     # .venv z rdzeniem, workerem i zależnościami testowymi (ignorowane przez git)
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
