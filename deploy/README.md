<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           deploy/README.md -->
<!-- Responsibility:   Documents README.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# deploy — przepis wydań Danaco Too

## Cel
Opis, jak z commita tego repozytorium powstaje wydanie i jak trafia na staging i produkcję. Wydania prowadzi
wspólny program serwera `danaco-release` (danaco-config: `danaco-server-config/bin/nexus/sbin/danaco-release`,
na serwerze `/usr/local/sbin/danaco-release`). Model jest wzorowany na Vercelu: każde wydanie jest niezmienne,
etapy tylko wskazują wydanie, promocja na produkcję nie przebudowuje kodu, a cofnięcie przestawia wskaźnik.

## Elementy
| Element | Zawartość wydania | Jak powstaje | Staging | Produkcja |
|---|---|---|---|---|
| `server` | `services/core`, `services/worker`, `packages/python`, `databases`, `deploy/steps/activate-server` | kopia ścieżek commita (`PATHS_server`); przed restartem etapu migracje bazy etapu (`deploy/steps/activate-server`) | `danaco-too-staging.service`, `danaco-too-worker-staging.service` (127.0.0.1:18483) | `danaco-too.service`, `danaco-too-worker.service` (127.0.0.1:18481) |
| `web` | witryna produktu i klient webowy `/app/` | `deploy/steps/build-web` (testy i `pnpm run build` w `apps/web`) | https://test-too.danaco-group.pl | https://too.danaco-group.pl |
| `design` | makiety systemu projektowego (`design/mockups`) | `deploy/steps/build-design` (kopia z rozwiązanymi dowiązaniami `too.css` i `logo`) | https://test-too.danaco-group.pl/mockups/ | https://too.danaco-group.pl/mockups/ |

Instalatory klientów (Windows, Android, rozszerzenie przeglądarki) nie są wydaniami wdrażanymi: publikuje je
`tools/release/publish.sh` do katalogu `/danaco-nexus/danaco-projects/danaco-too/data/production/web/downloads`
(adres https://too.danaco-group.pl/releases/).

## Skrypty kroków
| Plik | Wywołanie | Rola |
|---|---|---|
| `deploy/steps/build-web` | `<script> SOURCE OUTPUT` | budowa elementu `web` |
| `deploy/steps/build-design` | `<script> SOURCE OUTPUT` | budowa elementu `design` |
| `deploy/steps/activate-server` | `<script> STAGE RELEASE_DIR` | migracje bazy etapu przed restartem jednostek |

## Dane i logi etapu
Dane etapu leżą poza wydaniem, w katalogu projektu `/danaco-nexus/danaco-projects/danaco-too`:

| Ścieżka | Zawartość |
|---|---|
| `data/<stage>/server` | dom konta usług i dane rdzenia i workera (pliki `0600`) |
| `data/<stage>/server/databases` | klaster PostgreSQL 18 etapu (gniazdo `databases/run/.s.PGSQL.5432`) |
| `data/production/web/downloads` | instalatory klientów i manifest aktualizacji `latest.json` |
| `logs/<stage>/server` | logi plikowe rdzenia i workera |
| `logs/deployments.tsv` | historia operacji `danaco-release` |

## Polecenia
Na danaco-nexus, w katalogu `/danaco-nexus/danaco-projects/danaco-too`:

```sh
sudo danaco-release build server             # wydanie z origin/main (albo --ref <commit|tag>)
sudo danaco-release preview server           # najnowsze wydanie na staging, restart, kontrola /api/health
sudo danaco-release promote server           # to samo wydanie na produkcję; poprzednie zostaje jako previous
sudo danaco-release rollback server          # produkcja wraca do previous (natychmiast)
danaco-release status                        # wskaźniki etapów i commity wydań
```

## Plik release.conf
| Klucz | Znaczenie |
|---|---|
| `PROJECT_GROUP` | grupa plików wydań (odczyt dla konta usług `danaco-too-embedding-api`) |
| `ELEMENTS` | elementy projektu |
| `PATHS_<element>` | ścieżki commita kopiowane do wydania, gdy element nie ma skryptu budowy |
| `BUILD_<element>` | skrypt budowy: `<script> SOURCE OUTPUT`, uruchamiany z konta wydającego, nie z roota |
| `ACTIVATE_<element>` | skrypt aktywacji przed restartem (`<script> STAGE RELEASE_DIR`, root, z katalogu wydania); przy `preview` i `promote`, nie przy cofnięciu — migracje muszą być zgodne wstecz z poprzednim wydaniem |
| `READERS_<element>` | konta z odczytem wydania przez ACL (Caddy dla `web` i `design`) |
| `UNITS_<element>_<stage>` | jednostki systemd restartowane po zmianie wskaźnika etapu |
| `HEALTH_<element>_<stage>` | adres kontroli; odpowiedź 2xx w ciągu 60 s, połączenie z lokalnym serwerem |

Przepis jest czytany z wydawanego commita i kopiowany do wydania (`.release/release.conf`), więc promocja i
cofnięcie używają przepisu tego wydania, a nie bieżącego stanu repozytorium.

## Retencja
Jedna dla wszystkich projektów (standard katalogów danaco-config, rozdz. 8), bez klucza w przepisie; `danaco-release`
stosuje ją samoczynnie po `build` i `promote`, ręcznie `sudo danaco-release prune <element> [--dry-run]`. Zostają
3 najnowsze wydania elementu; gdy żadne z nich nie jest starsze niż 7 dni, zostaje też najnowsze wydanie starsze niż
7 dni; wydania wskazywane przez `current` i `previous` zostają zawsze; reszta idzie do kosza serwera.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
