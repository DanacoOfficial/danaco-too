<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/runbooks/release.md -->
<!-- Responsibility:   Documents release.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Wydanie Danaco Too — budowa, podpis i publikacja

Skrypty w `tools/release/` uruchamia na **danaco-nexus** konto `danaco-official`. Wytwory trafiają do katalogu
`/danaco-nexus/danaco-projects/danaco-too/data/production/web/downloads/` (serwuje go Caddy Nexusa; blok `handle_path /releases/*`
w `danaco-config`, `danaco-server-config/services/caddy/nexus/sites/danaco-too.caddy`) i są publicznie pod `https://too.danaco-group.pl/releases/`.
Witrynę i klienta webowego wdraża `danaco-release` (element `web`, opis `deploy/README.md`).

## Model kluczy

Wszystkie klucze podpisu leżą tylko na danaco-nexus, w `/etc/danaco/secrets/danaco-too/` (root, katalog 0710, konto budowy `danaco-official` ma ACL `--x` na katalogu):

| Plik | Prawa | Do czego |
|---|---|---|
| `android-keystore/danaco-too-release.jks` | root 0640, ACL odczytu dla konta budowy | PKCS12, alias `danaco-too`, RSA 4096, ważność 30 lat, DN `CN=Danaco Too, O=Danaco Holding Group Sp. z o.o., C=PL` |
| `android-keystore/android-keystore.pass` | root 0640, ACL odczytu dla konta budowy | `STOREPASS` i `KEYPASS` (te same; PKCS12), losowe 32 znaki, format `VARIABLE=wartość` do `source` |
| `updater-signing.key` | root 0640, ACL odczytu dla konta budowy | klucz tajny minisign (rsign2) podpisu `latest.json` i wytworów |
| `updater-signing.pass` | root 0640, ACL odczytu dla konta budowy | hasło klucza minisign (jedna linia) |
| `updater-signing.pub` | root 0644 | klucz publiczny minisign (wbudowywany w klienty przy aktualizacjach) |

Uzasadnienie modelu: budowa działa na koncie `danaco-official` bez `sudo`, więc potrzebuje odczytu dokładnie tych plików. Zamiast czytać je przez `sudo -n cat`
(co wymagałoby szerokiego uprawnienia sudo w skryptach i jego logowania w każdym kroku), konto budowy ma ACL odczytu (`r`) **tylko** na czterech plikach
z sekretami, a na katalogach wyłącznie `x` (przejście bez listowania): inne konta nic nie odczytają, a skrypt nie potrzebuje
roota. Hasła są czytane z plików do zmiennych środowiska procesu potomnego (`apksigner --ks-pass env:STOREPASS`) i do pseudoterminala `rsign`
(`tools/release/rsign-password.py`) — nigdy nie trafiają do wiersza poleceń, dziennika ani repozytorium. Zmiany praw wykonuje wyłącznie root
(`sudo setfacl`); wykaz plików: `danaco-server-config/secrets-manifest.md` i `/etc/danaco/secrets/secrets-descriptions.tsv`.

Kopie zapasowe kluczy: utrata keystore'a Androida uniemożliwia aktualizację zainstalowanych aplikacji (inny certyfikat), dlatego keystore obejmuje kopia
administratora poza repozytorium.

`rsign` (rsign2 0.6.7, minisign w Rust; ten sam format kluczy i podpisów co `minisign`): `/danaco-nexus/danaco-cache/build/rsign2/bin/rsign` (inna ścieżka: zmienna `DANACO_TOO_RSIGN`; bez obu — `rsign` z PATH);
odtworzenie: `cargo install rsign2 --version 0.6.7 --locked --root /danaco-nexus/danaco-cache/build/rsign2`.

## Wersja

Jedno źródło: `contracts/schemas/version.json` (`version` = X.Y.Z, `codeVersion` = versionCode Androida). Android czyta plik wprost; pozostałe składniki
(Tauri, Cargo, `package.json`) muszą mieć tę samą wersję — `tools/release/version.sh check` (wywołują je skrypty budowy), `tools/release/version.sh set X.Y.Z`
podnosi wersję wszędzie (potem `cargo build`, żeby odświeżyć `Cargo.lock`).

## Procedura

```
git fetch && git checkout <tag/gałąź wydania> && git status        # czyste drzewo
tools/ladder.sh fast                                               # bramka (pełna: ladder release)
tools/release/build-android.sh     # assembleRelease → zipalign → apksigner sign → apksigner verify
tools/release/build-windows.sh     # Tauri NSIS krzyżowo (cargo-xwin); BEZ podpisu Windows: signed:false w manifeście
tools/release/build-windows-msi.sh # Tauri MSI (WiX) w maszynie strefy windows (danaco-vm); BEZ podpisu Windows: signed:false
tools/release/test-update-android.sh # aktualizacja Androida w miejscu z wersji poprzedniej (emulator strefy android)
tools/release/test-update-windows.sh # aktualizacja NSIS i MSI w miejscu z wersji poprzedniej (maszyna strefy windows)
tools/release/build-extension.sh   # ZIP rozszerzenia + SHA-256
tools/release/build-web.sh         # ZIP klienta webowego + SHA-256 (witrynę wydaje element web programu danaco-release)
tools/release/publish.sh --dry-run   # próba: weryfikacja, podpis minisign, latest.json (bez kopiowania do katalogu publikacji)
tools/release/publish.sh           # kopia do data/production/web/downloads projektu, kontrola HTTPS
```

Wytwory: `artifacts/release/<version>/` (poza repozytorium). `latest.json`:
`{"version","date","files":[{"name","version","file","sha256","size","signature","signed","signingMethod"}]}`; `signature` to treść `<file>.minisig`
(podpis minisign wytworu); `latest.json.minisig` podpisuje cały manifest. Weryfikacja przez klienta:
`minisign -V -p updater-signing.pub -m latest.json` (albo `rsign verify -p updater-signing.pub -x latest.json.minisig latest.json`).
Windows jest niepodpisany (`signed:false`; Smart App Control może blokować instalator).

Instalator MSI (`Danaco-Too_<version>_x64_pl-PL.msi`) powstaje wyłącznie na Windows, bo WiX nie działa na Linuksie. `build-windows-msi.sh`
buduje interfejs na danaco-nexus, przesyła do maszyny strefy `windows` tylko `Cargo.toml`, `Cargo.lock`, `apps/windows/src-tauri`, `apps/windows/dist`
i `contracts/schemas/text-pl.json`, buduje MSI dla `x86_64-pc-windows-msvc`, pobiera sam plik `.msi` i zawsze kończy sesję maszyny. Klucze podpisu
nie trafiają do maszyny: podpis minisign dodaje `publish.sh` na danaco-nexus. Zmienne: `DANACO_TOO_VM` (program strefy, domyślnie `danaco-vm`)
i `DANACO_TOO_MSI_JOB` (identyfikator zadania strefy). MSI instaluje aplikację dla całego komputera i nie wykonuje zaczepów NSIS
(`installer/hooks.nsh`); zaczepy rejestrują tylko manifest natywnego hosta, którego aplikacja i rozszerzenie jeszcze nie używają.

Zmienne `publish.sh`: `DANACO_TOO_RELEASES_DIRECTORY` (katalog publikacji, domyślnie `data/production/web/downloads` projektu powyżej) i `DANACO_TOO_RELEASES_ADDRESS` (adres kontrolny, domyślnie `https://too.danaco-group.pl/releases`).
Próbę bez produkcji wykonuje się z własnym kluczem próbnym (`DANACO_TOO_SECRETS`), katalogiem wytworów (`DANACO_TOO_RELEASE_RESULT`), katalogiem publikacji w `$TMPDIR` i lokalnym serwerem HTTP jako adresem kontrolnym.

## Checklista wydania

| # | Pozycja | Dowód |
|---|---|---|
| 1 | `ladder release` zielony na kandydacie wydania | `artifacts/test-runs/release/<sha>-*.log` |
| 2 | Wszystkie scenariusze odbioru (`tests/e2e/scenarios`) `PASS` lub odstępstwo | wyniki scenariuszy |
| 3 | `gitleaks` i kontrola kluczy oraz adresów wewnętrznych w wytworach klienta bez trafień | wyniki (`tools/secret-scan.sh`) |
| 4 | Budżety rozmiaru spełnione lub odstępstwo (APK ≤ 25 MB, NSIS i MSI ≤ 15 MB, ZIP ≤ 500 KB) | `tests/performance/size_budgets.sh` |
| 5 | Klucze podpisu istnieją, odciski zapisane | `apksigner verify --print-certs`, odcisk SHA-256 certyfikatu, klucz publiczny minisign |
| 6 | Test aktualizacji z poprzedniej wersji na nową zaliczony | wynik `tools/release/test-update-android.sh` (Android) i `tools/release/test-update-windows.sh` (Windows) |
| 7 | Zgoda Danaco Official na publikację | wpis w rejestrze decyzji |

## Cofnięcie

`publish.sh` zostawia poprzednie `latest.json` i `latest.json.minisig` jako `*.previous` w katalogu wydań. Powrót:

```
cd /danaco-nexus/danaco-projects/danaco-too/data/production/web/downloads \
  && cp -p latest.json.previous latest.json && { [ ! -f latest.json.minisig.previous ] || cp -p latest.json.minisig.previous latest.json.minisig; }
```

W katalogu zostają wytwory bieżącej i poprzedniej wersji (starsze usuwa się ręcznie do kosza); wycofanie wersji w rdzeniu: `min_supported`. Po cofnięciu sprawdź
`curl -s https://too.danaco-group.pl/releases/latest.json` i podpis minisign (jeśli poprzednie wydanie nie miało `.minisig`, klienci weryfikujący podpis go odrzucą).

## Rotacja i awarie

- Zmiana hasła keystore'a: `keytool -storepasswd` na kopii, podmiana pliku i `.pass` przez root (`sudo install`, ACL odczytu dla konta budowy), wpis w rejestrze.
- Wymiana klucza minisign: nowy klucz publiczny trzeba wbudować w klienty **przed** wydaniem podpisanym nowym kluczem.
- `Brak read …` w skrypcie: ACL konta budowy zginęła po odtworzeniu pliku — `sudo setfacl -m u:danaco-official:r <file>`.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
