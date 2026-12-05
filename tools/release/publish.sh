#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/publish.sh
# Responsibility:   Implements publish.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Publikacja wydania Danaco Too: podpis minisign wytworów i latest.json, kopia do katalogu data/production/web/downloads projektu na danaco-nexus
# (serwowanego przez Caddy pod https://too.danaco-group.pl/releases/), kontrola przez HTTPS.
#   tools/release/publish.sh [--dry-run] [--join]
#   --dry-run tylko weryfikacja i generacja latest.json w katalogu wytworów, bez kopiowania do katalogu publikacji
#   --join    wydanie częściowe: do latest.json trafiają też bez zmian wpisy z opublikowanego latest.json dla składników,
#             których nie ma w tym wydaniu (np. tylko APK; Windows i rozszerzenie zostają przy swojej wersji).
#             Opcja czyta pola opublikowanego latest.json (version, date, files); po zmianie nazw pól pierwsze wydanie musi być pełne (bez --join).
# Wejście: <RESULT>/<version>/*.manifest.json (zapisują je build-android.sh, build-windows.sh, build-extension.sh).
# Zmienne: DANACO_TOO_RELEASES_DIRECTORY (katalog publikacji), DANACO_TOO_RELEASES_ADDRESS (adres kontrolny HTTPS).
# Publikacja: kopia lokalna do katalogu data/production/web/downloads (plik tymczasowy, kontrola SHA-256, potem mv; latest.json na końcu).
# Przed nadpisaniem poprzedni latest.json zostaje jako latest.json.previous (powrót: docs/runbooks/release.md).
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

DRY_RUN=0
JOIN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --join) JOIN=1 ;;
    *) error "nieznana opcja: $arg" ;;
  esac
done

TARGET_DIRECTORY="${DANACO_TOO_RELEASES_DIRECTORY:-/danaco-nexus/danaco-projects/danaco-too/data/production/web/downloads}"
ADDRESS="${DANACO_TOO_RELEASES_ADDRESS:-https://too.danaco-group.pl/releases}"

required_items jq sha256sum python3 curl
bash "$ROOT/tools/release/version.sh" check > /dev/null

VERSION="$(version)"
DIRECTORY="$RESULT/$VERSION"
[ -d "$DIRECTORY" ] || error "brak katalogu wytworów $DIRECTORY (najpierw build-*.sh)"
shopt -s nullglob
MANIFESTS=("$DIRECTORY"/*.manifest.json)
[ "${#MANIFESTS[@]}" -gt 0 ] || error "brak manifestów wytworów w $DIRECTORY"

info "wydanie $VERSION: ${#MANIFESTS[@]} wytwory, weryfikacja i podpis minisign"
ENTRIES=()
FILES_TO_SEND=()
for m in "${MANIFESTS[@]}"; do
  [ "$(jq -r .version "$m")" = "$VERSION" ] || error "manifest $m jest z innej wersji niż $VERSION"
  file="$DIRECTORY/$(jq -r .file "$m")"
  [ -f "$file" ] || error "brak wytworu $file"
  [ "$(file_sha256 "$file")" = "$(jq -r .sha256 "$m")" ] || error "skrót SHA-256 ≠ manifest: $file"
  if [ "$(jq -r '.signed' "$m")" = true ] && [[ "$file" == *.apk ]]; then
    required_items apksigner
    apksigner verify "$file" > /dev/null || error "apksigner verify nieudany: $file"
  fi
  sign_minisign "$file" "version:$VERSION file:$(basename "$file")"
  check_minisign "$file"
  jq --rawfile signature "$file.minisig" \
    '{name, version, file, sha256, size, signature:$signature, signed, signingMethod}' "$m" > "$m.entry"
  ENTRIES+=("$m.entry")
  FILES_TO_SEND+=("$file" "$file.minisig" "$file.sha256")
  info "   $(basename "$file"): SHA-256 $(file_sha256 "$file" | cut -c1-16)…, minisign OK"
done

LATEST="$DIRECTORY/latest.json"
if [ "$JOIN" -eq 1 ]; then
  PUBLISHED="$DIRECTORY/latest.json.published"
  curl -fsS --max-time 60 -o "$PUBLISHED" "$ADDRESS/latest.json" || error "nie udało się pobrać $ADDRESS/latest.json"
  jq -e '.files | type == "array"' "$PUBLISHED" > /dev/null || error "opublikowany latest.json ma stary format (brak tablicy files); pierwsze wydanie po zmianie nazw pól musi być pełne (bez --join)"
  # Wpisy innych składników bez zmian (ich pliki i podpisy już leżą w katalogu wydań).
  jq -c --slurpfile new <(jq -s '.' "${ENTRIES[@]}") '[.files[] | select(.name as $n | ($new[0] | map(.name) | index($n)) | not)]' \
    "$PUBLISHED" > "$DIRECTORY/latest.json.remaining"
  info "--join: zachowane wpisy: $(jq -r 'map(.file) | join(", ")' "$DIRECTORY/latest.json.remaining")"
  jq -s --arg version "$VERSION" --arg date "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --slurpfile rest "$DIRECTORY/latest.json.remaining" \
    '{version:$version, date:$date, files:((. + $rest[0]) | sort_by(.name))}' "${ENTRIES[@]}" > "$LATEST"
  rm -f "$PUBLISHED" "$DIRECTORY/latest.json.remaining"
else
  jq -s --arg version "$VERSION" --arg date "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    '{version:$version, date:$date, files:(sort_by(.name))}' "${ENTRIES[@]}" > "$LATEST"
fi
rm -f "${ENTRIES[@]}"
sign_minisign "$LATEST" "version:$VERSION file:latest.json"
check_minisign "$LATEST"
info "latest.json podpisany minisign (key publiczny: $(sed -n 2p "$PUBLIC_KEY" | cut -c1-12)…)"

if [ "$DRY_RUN" -eq 1 ]; then
  info "--dry-run: bez kopiowania do katalogu publikacji; wytwory w $DIRECTORY"
  exit 0
fi

info "publikacja w $TARGET_DIRECTORY"
[ -d "$TARGET_DIRECTORY" ] && [ -w "$TARGET_DIRECTORY" ] || error "katalog publikacji niedostępny do zapisu: $TARGET_DIRECTORY"
# Jawna lista „skrót:nazwa” plików tego wydania (bez latest.json): przenoszone są wyłącznie one, a nie wszystko, co pasuje do .*.new.
COPIES=()
for p in "${FILES_TO_SEND[@]}"; do
  name="$(basename "$p")"
  [[ "$name" =~ ^[A-Za-z0-9._-]+$ ]] || error "niedozwolona nazwa pliku do publikacji: $name"
  COPIES+=("$(file_sha256 "$p"):$name")
done
# Pozostałości po przerwanej publikacji (.*.new) usuwamy przed kopiowaniem, żeby nie wpłynęły na to wydanie.
for old in "$TARGET_DIRECTORY"/.*.new; do
  rm -f "$old" || error "nie udało się usunąć pliku tymczasowego $old"
done
for p in "${FILES_TO_SEND[@]}" "$LATEST" "$LATEST.minisig"; do
  cp "$p" "$TARGET_DIRECTORY/.$(basename "$p").new" || error "kopiowanie nieudane: $p"
done
# 1. wytwory pod docelowymi nazwami (latest.json jeszcze stary): najpierw kontrola SHA-256 każdego pliku z listy, potem mv
for entry in "${COPIES[@]}"; do
  hash="${entry%%:*}"
  name="${entry#*:}"
  [ -f "$TARGET_DIRECTORY/.$name.new" ] || error "brak skopiowanego pliku .$name.new (latest.json NIE został przełączony)"
  [ "$(file_sha256 "$TARGET_DIRECTORY/.$name.new")" = "$hash" ] || error "skrót SHA-256 ≠ po kopiowaniu: $name (latest.json NIE został przełączony)"
done
for entry in "${COPIES[@]}"; do
  name="${entry#*:}"
  mv -f "$TARGET_DIRECTORY/.$name.new" "$TARGET_DIRECTORY/$name"
done

info "kontrola wytworów przez HTTPS przed przełączeniem latest.json"
DOWNLOADED="$(mktemp -d)"
trap 'rm -rf "$DOWNLOADED"' EXIT
while IFS=$'\t' read -r file sha; do
  code="$(curl -s -o "$DOWNLOADED/$file" -w '%{http_code}' --max-time 300 "$ADDRESS/$file")"
  [ "$code" = 200 ] || error "$ADDRESS/$file → HTTP $code (latest.json NIE został przełączony)"
  [ "$(file_sha256 "$DOWNLOADED/$file")" = "$sha" ] || error "skrót pobranego $file ≠ latest.json (latest.json NIE został przełączony)"
  info "   $ADDRESS/$file → 200, SHA-256 zgodny"
done < <(jq -r '.files[] | [.file, .sha256] | @tsv' "$LATEST")

# 2. przełączenie latest.json (poprzedni zostaje jako *.previous)
for f in latest.json latest.json.minisig; do
  [ ! -f "$TARGET_DIRECTORY/$f" ] || cp -p "$TARGET_DIRECTORY/$f" "$TARGET_DIRECTORY/$f.previous"
done
mv -f "$TARGET_DIRECTORY/.latest.json.minisig.new" "$TARGET_DIRECTORY/latest.json.minisig"
mv -f "$TARGET_DIRECTORY/.latest.json.new" "$TARGET_DIRECTORY/latest.json"

info "kontrola latest.json po publikacji (HTTPS, podpis)"
for a in latest.json latest.json.minisig; do
  code="$(curl -s -o "$DOWNLOADED/$a" -w '%{http_code}' --max-time 60 "$ADDRESS/$a")"
  [ "$code" = 200 ] || error "$ADDRESS/$a → HTTP $code"
  info "   $ADDRESS/$a → 200"
done
cmp -s "$DOWNLOADED/latest.json" "$LATEST" || error "pobrany latest.json różni się od wysłanego"
check_minisign "$DOWNLOADED/latest.json" "$DOWNLOADED/latest.json.minisig"
info "wydanie $VERSION opublikowane: skróty zgodne z latest.json, podpis minisign poprawny"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
