#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Publikacja wydania Danaco Too: podpis minisign wytworów i latest.json, kopia do katalogu data/production/web/downloads projektu na danaco-nexus
# (serwowanego przez Caddy pod https://too.danaco-group.pl/releases/), kontrola przez HTTPS.
#   tools/release/publish.sh [--sucho] [--dolacz]
#   --sucho   tylko weryfikacja i generacja latest.json w katalogu wytworów, bez kopiowania do katalogu publikacji
#   --dolacz  wydanie częściowe: do latest.json trafiają też bez zmian wpisy z opublikowanego latest.json dla składników,
#             których nie ma w tym wydaniu (np. tylko APK; Windows i rozszerzenie zostają przy swojej wersji)
# Wejście: <WYNIK>/<wersja>/*.manifest.json (zapisują je build-android.sh, build-windows.sh, build-extension.sh).
# Zmienne: DANACO_TOO_KATALOG_WYDAN (katalog publikacji), DANACO_TOO_ADRES_WYDAN (adres kontrolny HTTPS).
# Publikacja: kopia lokalna do katalogu data/production/web/downloads (plik tymczasowy, kontrola SHA-256, potem mv; latest.json na końcu).
# Przed nadpisaniem poprzedni latest.json zostaje jako latest.json.poprzedni (powrót: docs/runbooks/release.md).
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

DRY_RUN=0
JOIN=0
for arg in "$@"; do
  case "$arg" in
    --sucho) DRY_RUN=1 ;;
    --dolacz) JOIN=1 ;;
    *) blad "nieznana opcja: $arg" ;;
  esac
done

TARGET_DIRECTORY="${DANACO_TOO_DIRECTORY_RELEASES:-/danaco-nexus/danaco-projects/danaco-too/data/production/web/downloads}"
ADDRESS="${DANACO_TOO_ADDRESS_RELEASES:-https://too.danaco-group.pl/releases}"

required_items jq sha256sum python3 curl
bash "$ROOT/tools/release/version.sh" sprawdz > /dev/null

WER="$(version)"
DIRECTORY="$RESULT/$WER"
[ -d "$DIRECTORY" ] || error "brak katalogu wytworów $DIRECTORY (najpierw build-*.sh)"
shopt -s nullglob
MANIFESTS=("$DIRECTORY"/*.manifest.json)
[ "${#MANIFESTS[@]}" -gt 0 ] || error "brak manifestów wytworów w $DIRECTORY"

info "wydanie $WER: ${#MANIFESTS[@]} wytwory, weryfikacja i podpis minisign"
ENTRIES=()
FILES_TO_SEND=()
for m in "${MANIFESTS[@]}"; do
  [ "$(jq -r .wersja "$m")" = "$WER" ] || error "manifest $m jest z innej wersji niż $WER"
  file="$DIRECTORY/$(jq -r .plik "$m")"
  [ -f "$file" ] || error "brak wytworu $file"
  [ "$(file_sha256 "$file")" = "$(jq -r .sha256 "$m")" ] || error "skrót SHA-256 ≠ manifest: $file"
  if [ "$(jq -r '.signed' "$m")" = true ] && [[ "$file" == *.apk ]]; then
    potrzebne apksigner
    apksigner verify "$file" > /dev/null || error "apksigner verify nieudany: $file"
  fi
  podpisz_minisign "$file" "wersja:$WER plik:$(basename "$file")"
  sprawdz_minisign "$file"
  jq --rawfile podpis "$file.minisig" \
    '{nazwa, wersja, plik, sha256, rozmiar, podpis:$signature, signed, sposobPodpisu}' "$m" > "$m.wpis"
  ENTRIES+=("$m.wpis")
  FILES_TO_SEND+=("$file" "$file.minisig" "$file.sha256")
  info "   $(basename "$file"): SHA-256 $(file_sha256 "$file" | cut -c1-16)…, minisign OK"
done

LATEST="$DIRECTORY/latest.json"
if [ "$JOIN" -eq 1 ]; then
  PUBLISHED="$DIRECTORY/latest.json.opublikowany"
  curl -fsS --max-time 60 -o "$PUBLISHED" "$ADDRESS/latest.json" || error "nie udało się pobrać $ADDRESS/latest.json"
  jq -e '.pliki | type == "array"' "$PUBLISHED" > /dev/null || error "opublikowany latest.json ma zły format"
  # Wpisy innych składników bez zmian (ich pliki i podpisy już leżą w katalogu wydań).
  jq -c --slurpfile nowe <(jq -s '.' "${ENTRIES[@]}") '[.pliki[] | select(.nazwa as $n | ($nowe[0] | map(.nazwa) | index($n)) | not)]' \
    "$PUBLISHED" > "$DIRECTORY/latest.json.pozostale"
  info "--dolacz: zachowane wpisy: $(jq -r 'map(.plik) | join(", ")' "$DIRECTORY/latest.json.pozostale")"
  jq -s --arg wersja "$WER" --arg data "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --slurpfile reszta "$DIRECTORY/latest.json.pozostale" \
    '{wersja:$version, data:$data, pliki:((. + $reszta[0]) | sort_by(.nazwa))}' "${ENTRIES[@]}" > "$LATEST"
  rm -f "$PUBLISHED" "$DIRECTORY/latest.json.pozostale"
else
  jq -s --arg wersja "$WER" --arg data "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    '{wersja:$version, data:$data, pliki:(sort_by(.nazwa))}' "${ENTRIES[@]}" > "$LATEST"
fi
rm -f "${ENTRIES[@]}"
sign_minisign "$LATEST" "wersja:$WER plik:latest.json"
check_minisign "$LATEST"
info "latest.json podpisany minisign (key publiczny: $(sed -n 2p "$PUBLIC_KEY" | cut -c1-12)…)"

if [ "$DRY_RUN" -eq 1 ]; then
  info "--sucho: bez kopiowania do katalogu publikacji; wytwory w $DIRECTORY"
  exit 0
fi

info "publikacja w $TARGET_DIRECTORY"
[ -d "$TARGET_DIRECTORY" ] && [ -w "$TARGET_DIRECTORY" ] || error "katalog publikacji niedostępny do zapisu: $TARGET_DIRECTORY"
# Jawna lista „skrót:nazwa” plików tego wydania (bez latest.json): przenoszone są wyłącznie one, a nie wszystko, co pasuje do .*.nowy.
COPIES=()
for p in "${FILES_TO_SEND[@]}"; do
  name="$(basename "$p")"
  [[ "$name" =~ ^[A-Za-z0-9._-]+$ ]] || error "niedozwolona nazwa pliku do publikacji: $name"
  COPIES+=("$(file_sha256 "$p"):$name")
done
# Pozostałości po przerwanej publikacji (.*.nowy) usuwamy przed kopiowaniem, żeby nie wpłynęły na to wydanie.
for old in "$TARGET_DIRECTORY"/.*.nowy; do
  rm -f "$old" || error "nie udało się usunąć pliku tymczasowego $old"
done
for p in "${FILES_TO_SEND[@]}" "$LATEST" "$LATEST.minisig"; do
  cp "$p" "$TARGET_DIRECTORY/.$(basename "$p").nowy" || error "kopiowanie nieudane: $p"
done
# 1. wytwory pod docelowymi nazwami (latest.json jeszcze stary): najpierw kontrola SHA-256 każdego pliku z listy, potem mv
for entry in "${COPIES[@]}"; do
  hash="${entry%%:*}"
  name="${entry#*:}"
  [ -f "$TARGET_DIRECTORY/.$name.nowy" ] || error "brak skopiowanego pliku .$name.nowy (latest.json NIE został przełączony)"
  [ "$(file_sha256 "$TARGET_DIRECTORY/.$name.nowy")" = "$hash" ] || error "skrót SHA-256 ≠ po kopiowaniu: $name (latest.json NIE został przełączony)"
done
for entry in "${COPIES[@]}"; do
  name="${entry#*:}"
  mv -f "$TARGET_DIRECTORY/.$name.nowy" "$TARGET_DIRECTORY/$name"
done

info "kontrola wytworów przez HTTPS przed przełączeniem latest.json"
DOWNLOADED="$(mktemp -d)"
trap 'rm -rf "$DOWNLOADED"' EXIT
while IFS=$'\t' read -r file sha; do
  code="$(curl -s -o "$DOWNLOADED/$file" -w '%{http_code}' --max-time 300 "$ADDRESS/$file")"
  [ "$code" = 200 ] || error "$ADDRESS/$file → HTTP $code (latest.json NIE został przełączony)"
  [ "$(file_sha256 "$DOWNLOADED/$file")" = "$sha" ] || error "skrót pobranego $file ≠ latest.json (latest.json NIE został przełączony)"
  info "   $ADDRESS/$file → 200, SHA-256 zgodny"
done < <(jq -r '.pliki[] | [.plik, .sha256] | @tsv' "$LATEST")

# 2. przełączenie latest.json (poprzedni zostaje jako *.poprzedni)
for f in latest.json latest.json.minisig; do
  [ ! -f "$TARGET_DIRECTORY/$f" ] || cp -p "$TARGET_DIRECTORY/$f" "$TARGET_DIRECTORY/$f.poprzedni"
done
mv -f "$TARGET_DIRECTORY/.latest.json.minisig.nowy" "$TARGET_DIRECTORY/latest.json.minisig"
mv -f "$TARGET_DIRECTORY/.latest.json.nowy" "$TARGET_DIRECTORY/latest.json"

info "kontrola latest.json po publikacji (HTTPS, podpis)"
for a in latest.json latest.json.minisig; do
  code="$(curl -s -o "$DOWNLOADED/$a" -w '%{http_code}' --max-time 60 "$ADDRESS/$a")"
  [ "$code" = 200 ] || error "$ADDRESS/$a → HTTP $code"
  info "   $ADDRESS/$a → 200"
done
cmp -s "$DOWNLOADED/latest.json" "$LATEST" || error "pobrany latest.json różni się od wysłanego"
check_minisign "$DOWNLOADED/latest.json" "$DOWNLOADED/latest.json.minisig"
info "wydanie $WER opublikowane: skróty zgodne z latest.json, podpis minisign poprawny"
