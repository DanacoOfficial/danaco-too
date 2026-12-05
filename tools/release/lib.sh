#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Wspólne funkcje skryptów wydań Danaco Too. Wczytywane przez `source`, nie uruchamiane.
# Budowa i podpis wyłącznie na danaco-nexus: klucze są w /etc/danaco/secrets/danaco-too/ (decyzja „klucze podpisu tylko na danaco-nexus”) i nigdy
# nie trafiają do repozytorium ani na inne serwery. Wartości sekretów nie są wypisywane.

# Zmienne poniżej używają skrypty wczytujące ten plik (source).
# shellcheck disable=SC2034
KORZEN="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export KORZEN
SEKRETY="${DANACO_TOO_SEKRETY:-/etc/danaco/secrets/danaco-too}"
KEYSTORE="${DANACO_TOO_KEYSTORE:-$SEKRETY/android-keystore/danaco-too-release.jks}"
KEYSTORE_HASLA="${DANACO_TOO_KEYSTORE_HASLA:-$SEKRETY/android-keystore/android-keystore.pass}"
KLUCZ_AKTUALIZACJI="${DANACO_TOO_KLUCZ_AKTUALIZACJI:-$SEKRETY/updater-signing.key}"
HASLO_AKTUALIZACJI="${DANACO_TOO_HASLO_AKTUALIZACJI:-$SEKRETY/updater-signing.pass}"
KLUCZ_PUBLICZNY="${DANACO_TOO_KLUCZ_PUBLICZNY:-$SEKRETY/updater-signing.pub}"
# `rsign` (rsign2 0.6.7) to minisign w Rust: ten sam format kluczy i podpisów. Kolejność: DANACO_TOO_RSIGN → katalog budów
# nexusa (układ E5: /danaco-nexus/danaco-cache/build/rsign2) → rsign w PATH. Odtworzenie:
# cargo install rsign2 --version 0.6.7 --locked --root /danaco-nexus/danaco-cache/build/rsign2
RSIGN_DOMYSLNY="/danaco-nexus/danaco-cache/build/rsign2/bin/rsign"
if [ -n "${DANACO_TOO_RSIGN:-}" ]; then RSIGN="$DANACO_TOO_RSIGN"
elif [ -x "$RSIGN_DOMYSLNY" ]; then RSIGN="$RSIGN_DOMYSLNY"
else RSIGN="$(command -v rsign 2>/dev/null || printf '%s' "$RSIGN_DOMYSLNY")"; fi
ALIAS_KEYSTORE="danaco-too"

# Budżet rozmiaru ZIP rozszerzenia (500 KB, metryka „Rozmiar rozszerzenia (ZIP)”) — wspólny dla build-extension.sh i tests/performance/size_budgets.sh.
BUDZET_ZIP_ROZSZERZENIA=512000
export BUDZET_ZIP_ROZSZERZENIA

# Katalog wytworów:<WYNIK>/<wersja>/ (poza repozytorium: artifacts/ jest w .gitignore).
WYNIK="${DANACO_TOO_WYDANIE_WYNIK:-$KORZEN/artifacts/release}"

info() { printf '[wydanie] %s\n' "$*"; }
blad() { printf '[wydanie] BŁĄD: %s\n' "$*" >&2; exit 1; }

potrzebne() { # polecenie...
  local p
  for p in "$@"; do command -v "$p" > /dev/null 2>&1 || blad "brak polecenia: $p (wydania buduje się na danaco-nexus)"; done
}

# Jedno źródło wersji: contracts/schemas/version.json ("wersja" — nazwa, "kodWersji" — versionCode Androida).
wersja() { jq -er '.wersja' "$KORZEN/contracts/schemas/version.json"; }
kod_wersji() { jq -er '.kodWersji' "$KORZEN/contracts/schemas/version.json"; }

katalog_wersji() { local w; w="$(wersja)"; mkdir -p "$WYNIK/$w"; printf '%s\n' "$WYNIK/$w"; }

sha256_pliku() { sha256sum "$1" | cut -d' ' -f1; }
rozmiar_pliku() { stat -c %s "$1"; }

wymagaj_odczytu() { # plik — czy konto budowy może odczytać plik z sekretami (bez wypisywania treści)
  [ -r "$1" ] || blad "brak odczytu $1 (ACL konta budowy: setfacl -m u:danaco-official:r; opis w docs/runbooks/release.md)"
}

# Podpis minisign: hasło klucza z pliku podaje pomocnik przez pseudoterminal (rsign pyta tylko na terminalu).
podpisz_minisign() { # plik [komentarz zaufany] -> plik.minisig
  local plik="$1" komentarz="${2:-}"
  wymagaj_odczytu "$KLUCZ_AKTUALIZACJI"; wymagaj_odczytu "$HASLO_AKTUALIZACJI"
  [ -x "$RSIGN" ] || blad "brak $RSIGN (cargo install rsign2 --version 0.6.7 --locked --root $(dirname "$(dirname "$RSIGN")"))"
  local args=(sign -p "$KLUCZ_PUBLICZNY" -s "$KLUCZ_AKTUALIZACJI" -x "$plik.minisig")
  [ -z "$komentarz" ] || args+=(-t "$komentarz")
  python3 -I "$KORZEN/tools/release/rsign-password.py" "$HASLO_AKTUALIZACJI" 1 -- "$RSIGN" "${args[@]}" "$plik" > /dev/null 2>&1 \
    || blad "podpis minisign nieudany: $plik"
  [ -s "$plik.minisig" ] || blad "brak podpisu: $plik.minisig"
}

sprawdz_minisign() { # plik [plik.minisig] [klucz publiczny]
  local plik="$1" podpis="${2:-$1.minisig}" klucz="${3:-$KLUCZ_PUBLICZNY}"
  "$RSIGN" verify -p "$klucz" -x "$podpis" "$plik" > /dev/null 2>&1 || blad "weryfikacja minisign nieudana: $plik"
}

# Zapis manifestu wytworu (obok pliku): <plik>.manifest.json — czyta go publish.sh.
zapisz_manifest() { # plik nazwa_czytelna podpisane(true|false) sposob_podpisu
  local plik="$1" nazwa="$2" podpisane="$3" sposob="$4"
  jq -n --arg nazwa "$nazwa" --arg wersja "$(wersja)" --arg plik "$(basename "$plik")" \
    --arg sha "$(sha256_pliku "$plik")" --argjson rozmiar "$(rozmiar_pliku "$plik")" \
    --argjson signed "$podpisane" --arg sposob "$sposob" \
    '{nazwa:$nazwa, wersja:$wersja, plik:$plik, sha256:$sha, rozmiar:$rozmiar, signed:$signed, sposobPodpisu:$sposob}' \
    > "$plik.manifest.json"
}

zapisz_sha256() { # plik -> plik.sha256 (format sha256sum)
  ( cd "$(dirname "$1")" && sha256sum "$(basename "$1")" > "$(basename "$1").sha256" )
}
