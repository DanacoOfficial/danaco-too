# Wydanie Danaco Too — budowa, podpis i publikacja (faza „wydania”)

Skrypty w `tools/release/`, uruchamiane wyłącznie na **danaco-nexus** (konto `admin`). Wytwory trafiają na danaco-server do
`/danaco-server/danaco-projects/danaco-too/environments/production/data/public-releases/` i są publicznie pod `https://too.danaco-group.pl/releases/`.

## Model kluczy (decyzja „klucze podpisu tylko na danaco-nexus”)

Wszystkie klucze podpisu leżą tylko na danaco-nexus, w `/etc/danaco/secrets/danaco-too/` (root, katalog 0710, ACL `u:admin:--x`):

| Plik | Prawa | Do czego |
|---|---|---|
| `android-keystore/danaco-too-release.jks` | root 0640, ACL `u:admin:r` | PKCS12, alias `danaco-too`, RSA 4096, ważność 30 lat, DN `CN=Danaco Too, O=Danaco Holding Group Sp. z o.o., C=PL` |
| `android-keystore/android-keystore.pass` | root 0640, ACL `u:admin:r` | `STOREPASS` i `KEYPASS` (te same; PKCS12), losowe 32 znaki, format `ZMIENNA=wartość` do `source` |
| `updater-signing.key` | root 0640, ACL `u:admin:r` | klucz tajny minisign (rsign2) podpisu `latest.json` i wytworów |
| `updater-signing.pass` | root 0640, ACL `u:admin:r` | hasło klucza minisign (jedna linia) |
| `updater-signing.pub` | root 0644 | klucz publiczny minisign (wbudowywany w klienty przy aktualizacjach) |

Uzasadnienie modelu: budowa działa na koncie `admin` bez `sudo`, więc potrzebuje odczytu dokładnie tych plików. Zamiast czytać je przez `sudo -n cat`
(co wymagałoby szerokiego uprawnienia sudo w skryptach i jego logowania w każdym kroku), konto `admin` ma ACL odczytu (`r`) **tylko** na czterech plikach
z sekretami, a na katalogach wyłącznie `x` (przejście bez listowania): inne konta (agent, klienci środowisk) nic nie odczytają, a skrypt nie potrzebuje
roota. Hasła są czytane z plików do zmiennych środowiska procesu potomnego (`apksigner --ks-pass env:STOREPASS`) i do pseudoterminala `rsign`
(`tools/release/rsign-haslo.py`) — nigdy nie trafiają do wiersza poleceń, dziennika ani repozytorium. Zmiany praw wykonuje wyłącznie root
(`sudo setfacl`); wykaz plików: `danaco-server-config/secrets-manifest.md` i `secrets/opisy-sekretow.tsv`.

Kopie zapasowe kluczy: utratę keystore'a Androida powoduje niemożność aktualizacji zainstalowanych aplikacji (inny certyfikat) — trzeba go objąć kopią
administratora (poza repozytorium i poza danaco-server).

`rsign` (rsign2 0.6.7, minisign w Rust; ten sam format kluczy i podpisów co `minisign`): `/danaco-nexus/danaco-cache/build/rsign2/bin/rsign` (inna ścieżka: zmienna `DANACO_TOO_RSIGN`; bez obu — `rsign` z PATH);
odtworzenie: `cargo install rsign2 --version 0.6.7 --locked --root /danaco-nexus/danaco-cache/build/rsign2`.

## Wersja

Jedno źródło: `contracts/version.json` (`wersja` = X.Y.Z, `kodWersji` = versionCode Androida). Android czyta plik wprost; pozostałe składniki
(Tauri, Cargo, `package.json`) muszą mieć tę samą wersję — `tools/release/wersja.sh sprawdz` (wywołują je skrypty budowy), `tools/release/wersja.sh ustaw X.Y.Z`
podnosi wersję wszędzie (potem `cargo build`, żeby odświeżyć `Cargo.lock`).

## Procedura

```
git fetch && git checkout <tag/gałąź wydania> && git status        # czyste drzewo
tools/ladder.sh fast                                               # bramka (pełna: ladder release)
tools/release/build-android.sh     # assembleRelease → zipalign → apksigner sign → apksigner verify
tools/release/build-windows.sh     # Tauri NSIS krzyżowo (cargo-xwin); BEZ podpisu Windows: signed:false w manifeście
tools/release/build-extension.sh   # ZIP rozszerzenia + SHA-256
tools/release/publish.sh --sucho   # próba: weryfikacja, podpis minisign, latest.json (bez wysyłki)
tools/release/publish.sh           # wysyłka na danaco-server, kontrola HTTPS
```

Wytwory: `artifacts/release/<wersja>/` (poza repozytorium). `latest.json`:
`{"wersja","data","pliki":[{"nazwa","wersja","plik","sha256","rozmiar","podpis","signed","sposobPodpisu"}]}`; `podpis` to treść `<plik>.minisig`
(podpis minisign wytworu); `latest.json.minisig` podpisuje cały manifest. Weryfikacja przez klienta:
`minisign -V -p updater-signing.pub -m latest.json` (albo `rsign verify -p updater-signing.pub -x latest.json.minisig latest.json`).
Windows jest niepodpisany do fazy C7 (`signed:false`; Smart App Control może blokować instalator).

## Checklista wydania (PC3 §T5.7)

| # | Pozycja | Dowód |
|---|---|---|
| 1 | A i B wydane i zweryfikowane | raporty |
| 2 | `ladder release` zielony na RC | `artifacts/test-runs/release/<sha>-*.log` |
| 3 | Wszystkie scenariusze odbioru (`tests/e2e/scenariusze`) `PASS` lub odstępstwo | `docs/acceptance/wyniki-*.md` |
| 4 | `gitleaks` i kontrola kluczy oraz adresów wewnętrznych w wytworach klienta bez trafień | wyniki (`tools/secret-scan.sh`) |
| 5 | Budżety rozmiaru spełnione lub odstępstwo (APK ≤ 25 MB, NSIS ≤ 15 MB, ZIP ≤ 500 KB) | `tests/performance/budzety_rozmiaru.sh` |
| 6 | Klucze podpisu istnieją, odciski zapisane | `apksigner verify --print-certs`, odcisk SHA-256 certyfikatu, klucz publiczny minisign |
| 7 | Test aktualizacji N-1 → N zaliczony | T5.5 |
| 8 | Runbook cofnięcia sprawdzony (przywrócenie `latest.json`) | próba |
| 9 | Zgoda Danaco Official na publikację i push | wpis w rejestrze decyzji |

Wydanie testowe 0.1.0 (faza „wydania”) jest kompilacją weryfikacyjną: pozycje o `ladder release`, scenariuszach odbioru, teście aktualizacji, runbooku cofnięcia i zgodzie Danaco Official zamyka się przy wydaniu produkcyjnym (po C7).

## Cofnięcie

`publish.sh` zostawia poprzednie `latest.json` i `latest.json.minisig` jako `*.poprzedni` w katalogu wydań. Powrót:

```
ssh danaco-server 'cd /danaco-server/danaco-projects/danaco-too/environments/production/data/public-releases \
  && cp -p latest.json.poprzedni latest.json && { [ ! -f latest.json.minisig.poprzedni ] || cp -p latest.json.minisig.poprzedni latest.json.minisig; }'
```

Poprzednie wytwory pozostają w katalogu (nie są usuwane); wycofanie wersji w rdzeniu: `min_supported`. Po cofnięciu sprawdź
`curl -s https://too.danaco-group.pl/releases/latest.json` i podpis minisign (jeśli poprzednie wydanie nie miało `.minisig`, klienci weryfikujący podpis go odrzucą).

## Rotacja i awarie

- Zmiana hasła keystore'a: `keytool -storepasswd` na kopii, podmiana pliku i `.pass` przez root (`sudo install`, ACL `u:admin:r`), wpis w rejestrze.
- Wymiana klucza minisign: nowy klucz publiczny trzeba wbudować w klienty **przed** wydaniem podpisanym nowym kluczem.
- `Brak odczytu …` w skrypcie: ACL konta budowy zginęła po odtworzeniu pliku — `sudo setfacl -m u:admin:r <plik>`.
