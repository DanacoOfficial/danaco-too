<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           README.md -->
<!-- Responsibility:   Documents README.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="design/brand/banner/banner-dark.png">
  <img src="design/brand/banner/banner.png" alt="Danaco Too" width="100%">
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
| Zakres | rdzeń (API, WebSocket/SSE, pamięć, kolejka, urządzenia, dostępy, audyt; kontrakt — wersja: pole `contractVersion` w `contracts/schemas/contract.json`; opis w [services/core/README.md](services/core/README.md)), klient webowy, aplikacje Android i Windows oraz rozszerzenie przeglądarki; wydania w `https://too.danaco-group.pl/releases/` |
| Repozytorium | GitHub `DanacoOfficial/danaco-too` (prywatne), gałąź `main` |

Lokalizacja na serwerze danaco-nexus: `/danaco-nexus/danaco-projects/danaco-too/repository`.

## Układ

```
apps/{web,android,windows,extension}        klienty (przeglądarka, Kotlin+Compose, Tauri 2, MV3)
services/{core,worker}                      rdzeń i worker (Python, Starlette + uvicorn)
packages/{typescript,kotlin,python}         wytwory generatorów i biblioteki współdzielone
contracts/{schemas,fixtures}                contract.json (jedyne źródło), design-tokens.json, version.json, text-pl.json; wektory podpisów
databases/migrations                        PostgreSQL 18 + pgvector (schemat wyłącznie w migracjach NNN_opis.sql)
tests/{integration,e2e,security,performance} testy przekrojowe (jednostkowe leżą w tests/ składników)
docs/{architecture,adr,runbooks}            architektura, decyzje, procedury (w tym testy i wydania)
design/{brand,mockups}                      znak, ikony, animacje i banery marki, makiety HTML (/mockups/)
deploy/                                     przepis wydań danaco-release (release.conf, steps/build-web, steps/build-design, steps/activate-server)
tools/                                      ladder.sh, generatory (tools/contracts), kontrola sekretów, skrypty wydania (tools/release)
```

## Szybki start

```bash
git config core.hooksPath .githooks     # pre-commit: białe znaki, ruff, shellcheck, gitleaks; pre-push: gitleaks + ladder fast
tools/setup-venv.sh                     # .venv z rdzeniem, workerem i zależnościami testowymi (ignorowane przez git)
tools/ladder.sh fast                    # składnia, lint, testy jednostkowe, świeżość kontraktu
tools/ladder.sh full                    # + testy integracyjne
node tools/contracts/generate.mjs    # regeneracja typów kontraktu
node tools/generate-tokens.mjs          # regeneracja tokenów wyglądu
```

Rdzeń lokalnie: [docs/runbooks/running-core-locally.md](docs/runbooks/running-core-locally.md). Kontrakt: [docs/runbooks/contract-regeneration.md](docs/runbooks/contract-regeneration.md). Architektura i decyzje: [docs/architecture/overview.md](docs/architecture/overview.md), [docs/adr/](docs/adr/).

## Zasady

- Wytwory generatorów (`packages/*/contract`, `contract.rs`, `design-tokens`) nie są edytowane ręcznie.
- Sekretów nie ma w repozytorium; hooki `pre-commit` i `pre-push` uruchamiają gitleaks, a wzór zmiennych to `.env.example`.

## Testy

Obowiązkowe dla każdej zmiany (hak `pre-push` i ten sam zestaw uruchamiany lokalnie przed scaleniem):

- `bash tools/ladder.sh fast`: składnia, lint, testy jednostkowe Pythona i TypeScript, zgodność tekstów interfejsu, świeżość kontraktu i tokenów;
- `bash tools/ladder.sh full`: testy integracyjne z mock modelu i rdzenia (`tests/integration`);
- gitleaks na historii, kontrola zależności i budowa elementów `web`, `design` i `server`.

Wymagające infrastruktury albo urządzeń (na danaco-nexus, przed promocją):

- `bash tests/run-integration.sh core`: rdzeń na tymczasowym klastrze PostgreSQL 18 z pgvector;
- `bash tools/ladder.sh release`: bezpieczeństwo (`tests/security`), wydajność (`tests/performance`), E2E rdzenia (`tests/e2e`);
- zestawy platform: emulator Androida (`DANACO_TOO_LADDER_ANDROID=1`), maszyna Windows (`DANACO_TOO_LADDER_WINDOWS=1`), rozszerzenie przeglądarki (`DANACO_TOO_LADDER_EXTENSION=1`).
- Interfejs i dokumentacja po polsku, identyfikatory kodu po angielsku.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
