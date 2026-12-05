#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/lib.sh
# Responsibility:   Implements lib.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Wspólne funkcje skryptów wydań Danaco Too. Wczytywane przez `source`, nie uruchamiane.
# Budowa i podpis wyłącznie na danaco-nexus: klucze są w /etc/danaco/secrets/danaco-too/ (decyzja „klucze podpisu tylko na danaco-nexus”) i nigdy
# nie trafiają do repozytorium ani na inne serwery. Wartości sekretów nie są wypisywane.

# Zmienne poniżej używają skrypty wczytujące ten plik (source).
# shellcheck disable=SC2034
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export ROOT
SECRETS="${DANACO_TOO_SECRETS:-/etc/danaco/secrets/danaco-too}"
KEYSTORE="${DANACO_TOO_KEYSTORE:-$SECRETS/android-keystore/danaco-too-release.jks}"
KEYSTORE_PASSWORD="${DANACO_TOO_KEYSTORE_PASSWORD:-$SECRETS/android-keystore/android-keystore.pass}"
UPDATE_KEY="${DANACO_TOO_UPDATE_KEY:-$SECRETS/updater-signing.key}"
UPDATE_PASSWORD="${DANACO_TOO_UPDATE_PASSWORD:-$SECRETS/updater-signing.pass}"
PUBLIC_KEY="${DANACO_TOO_PUBLIC_KEY:-$SECRETS/updater-signing.pub}"
# `rsign` (rsign2 0.6.7) to minisign w Rust: ten sam format kluczy i podpisów. Kolejność: DANACO_TOO_RSIGN → katalog budów
# nexusa (układ E5: /danaco-nexus/danaco-cache/build/rsign2) → rsign w PATH. Odtworzenie:
# cargo install rsign2 --version 0.6.7 --locked --root /danaco-nexus/danaco-cache/build/rsign2
RSIGN_DEFAULT="/danaco-nexus/danaco-cache/build/rsign2/bin/rsign"
if [ -n "${DANACO_TOO_RSIGN:-}" ]; then RSIGN="$DANACO_TOO_RSIGN"
elif [ -x "$RSIGN_DEFAULT" ]; then RSIGN="$RSIGN_DEFAULT"
else RSIGN="$(command -v rsign 2>/dev/null || printf '%s' "$RSIGN_DEFAULT")"; fi
ALIAS_KEYSTORE="danaco-too"

# Budżet rozmiaru ZIP rozszerzenia (500 KB, metryka „Rozmiar rozszerzenia (ZIP)”) — wspólny dla build-extension.sh i tests/performance/size_budgets.sh.
EXTENSION_ZIP_BUDGET=512000
export EXTENSION_ZIP_BUDGET

# Katalog wytworów: <RESULT>/<version>/ (poza repozytorium: artifacts/ jest w .gitignore).
RESULT="${DANACO_TOO_RELEASE_RESULT:-$ROOT/artifacts/release}"

info() { printf '[wydanie] %s\n' "$*"; }
error() { printf '[wydanie] BŁĄD: %s\n' "$*" >&2; exit 1; }

required_items() { # polecenie...
  local p
  for p in "$@"; do command -v "$p" > /dev/null 2>&1 || error "brak polecenia: $p (wydania buduje się na danaco-nexus)"; done
}

# Jedno źródło wersji: contracts/schemas/version.json ("version" — nazwa, "codeVersion" — versionCode Androida).
version() { jq -er '.version' "$ROOT/contracts/schemas/version.json"; }
version_code() { jq -er '.codeVersion' "$ROOT/contracts/schemas/version.json"; }

version_directory() { local w; w="$(version)"; mkdir -p "$RESULT/$w"; printf '%s\n' "$RESULT/$w"; }

file_sha256() { sha256sum "$1" | cut -d' ' -f1; }
file_size() { stat -c %s "$1"; }

require_readable() { # plik — czy konto budowy może odczytać plik z sekretami (bez wypisywania treści)
  [ -r "$1" ] || error "brak odczytu $1 (ACL konta budowy: setfacl -m u:danaco-official:r; opis w docs/runbooks/release.md)"
}

# Podpis minisign: hasło klucza z pliku podaje pomocnik przez pseudoterminal (rsign pyta tylko na terminalu).
sign_minisign() { # plik [komentarz zaufany] -> plik.minisig
  local file="$1" comment="${2:-}"
  require_readable "$UPDATE_KEY"; require_readable "$UPDATE_PASSWORD"
  [ -x "$RSIGN" ] || error "brak $RSIGN (cargo install rsign2 --version 0.6.7 --locked --root $(dirname "$(dirname "$RSIGN")"))"
  local args=(sign -p "$PUBLIC_KEY" -s "$UPDATE_KEY" -x "$file.minisig")
  [ -z "$comment" ] || args+=(-t "$comment")
  python3 -I "$ROOT/tools/release/rsign-password.py" "$UPDATE_PASSWORD" 1 -- "$RSIGN" "${args[@]}" "$file" > /dev/null 2>&1 \
    || error "podpis minisign nieudany: $file"
  [ -s "$file.minisig" ] || error "brak podpisu: $file.minisig"
}

check_minisign() { # plik [plik.minisig] [klucz publiczny]
  local file="$1" signature="${2:-$1.minisig}" key="${3:-$PUBLIC_KEY}"
  "$RSIGN" verify -p "$key" -x "$signature" "$file" > /dev/null 2>&1 || error "weryfikacja minisign nieudana: $file"
}

# Zapis manifestu wytworu (obok pliku): <plik>.manifest.json — czyta go publish.sh.
write_manifest() { # plik nazwa_czytelna podpisane(true|false) sposob_podpisu
  local file="$1" name="$2" signed="$3" method="$4"
  jq -n --arg name "$name" --arg version "$(version)" --arg file "$(basename "$file")" \
    --arg sha "$(file_sha256 "$file")" --argjson size "$(file_size "$file")" \
    --argjson signed "$signed" --arg signingMethod "$method" \
    '{name:$name, version:$version, file:$file, sha256:$sha, size:$size, signed:$signed, signingMethod:$signingMethod}' \
    > "$file.manifest.json"
}

write_sha256() { # plik -> plik.sha256 (format sha256sum)
  ( cd "$(dirname "$1")" && sha256sum "$(basename "$1")" > "$(basename "$1").sha256" )
}

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
