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

SUCHO=0
DOLACZ=0
for arg in "$@"; do
  case "$arg" in
    --sucho) SUCHO=1 ;;
    --dolacz) DOLACZ=1 ;;
    *) blad "nieznana opcja: $arg" ;;
  esac
done

CEL_KATALOG="${DANACO_TOO_KATALOG_WYDAN:-/danaco-nexus/danaco-projects/danaco-too/data/production/web/downloads}"
ADRES="${DANACO_TOO_ADRES_WYDAN:-https://too.danaco-group.pl/releases}"

potrzebne jq sha256sum python3 curl
bash "$KORZEN/tools/release/version.sh" sprawdz > /dev/null

WER="$(wersja)"
KATALOG="$WYNIK/$WER"
[ -d "$KATALOG" ] || blad "brak katalogu wytworów $KATALOG (najpierw build-*.sh)"
shopt -s nullglob
MANIFESTY=("$KATALOG"/*.manifest.json)
[ "${#MANIFESTY[@]}" -gt 0 ] || blad "brak manifestów wytworów w $KATALOG"

info "wydanie $WER: ${#MANIFESTY[@]} wytwory, weryfikacja i podpis minisign"
WPISY=()
PLIKI_DO_WYSLANIA=()
for m in "${MANIFESTY[@]}"; do
  [ "$(jq -r .wersja "$m")" = "$WER" ] || blad "manifest $m jest z innej wersji niż $WER"
  plik="$KATALOG/$(jq -r .plik "$m")"
  [ -f "$plik" ] || blad "brak wytworu $plik"
  [ "$(sha256_pliku "$plik")" = "$(jq -r .sha256 "$m")" ] || blad "skrót SHA-256 ≠ manifest: $plik"
  if [ "$(jq -r '.signed' "$m")" = true ] && [[ "$plik" == *.apk ]]; then
    potrzebne apksigner
    apksigner verify "$plik" > /dev/null || blad "apksigner verify nieudany: $plik"
  fi
  podpisz_minisign "$plik" "wersja:$WER plik:$(basename "$plik")"
  sprawdz_minisign "$plik"
  jq --rawfile podpis "$plik.minisig" \
    '{nazwa, wersja, plik, sha256, rozmiar, podpis:$podpis, signed, sposobPodpisu}' "$m" > "$m.wpis"
  WPISY+=("$m.wpis")
  PLIKI_DO_WYSLANIA+=("$plik" "$plik.minisig" "$plik.sha256")
  info "   $(basename "$plik"): SHA-256 $(sha256_pliku "$plik" | cut -c1-16)…, minisign OK"
done

LATEST="$KATALOG/latest.json"
if [ "$DOLACZ" -eq 1 ]; then
  OPUBLIKOWANY="$KATALOG/latest.json.opublikowany"
  curl -fsS --max-time 60 -o "$OPUBLIKOWANY" "$ADRES/latest.json" || blad "nie udało się pobrać $ADRES/latest.json"
  jq -e '.pliki | type == "array"' "$OPUBLIKOWANY" > /dev/null || blad "opublikowany latest.json ma zły format"
  # Wpisy innych składników bez zmian (ich pliki i podpisy już leżą w katalogu wydań).
  jq -c --slurpfile nowe <(jq -s '.' "${WPISY[@]}") '[.pliki[] | select(.nazwa as $n | ($nowe[0] | map(.nazwa) | index($n)) | not)]' \
    "$OPUBLIKOWANY" > "$KATALOG/latest.json.pozostale"
  info "--dolacz: zachowane wpisy: $(jq -r 'map(.plik) | join(", ")' "$KATALOG/latest.json.pozostale")"
  jq -s --arg wersja "$WER" --arg data "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --slurpfile reszta "$KATALOG/latest.json.pozostale" \
    '{wersja:$wersja, data:$data, pliki:((. + $reszta[0]) | sort_by(.nazwa))}' "${WPISY[@]}" > "$LATEST"
  rm -f "$OPUBLIKOWANY" "$KATALOG/latest.json.pozostale"
else
  jq -s --arg wersja "$WER" --arg data "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    '{wersja:$wersja, data:$data, pliki:(sort_by(.nazwa))}' "${WPISY[@]}" > "$LATEST"
fi
rm -f "${WPISY[@]}"
podpisz_minisign "$LATEST" "wersja:$WER plik:latest.json"
sprawdz_minisign "$LATEST"
info "latest.json podpisany minisign (klucz publiczny: $(sed -n 2p "$KLUCZ_PUBLICZNY" | cut -c1-12)…)"

if [ "$SUCHO" -eq 1 ]; then
  info "--sucho: bez kopiowania do katalogu publikacji; wytwory w $KATALOG"
  exit 0
fi

info "publikacja w $CEL_KATALOG"
[ -d "$CEL_KATALOG" ] && [ -w "$CEL_KATALOG" ] || blad "katalog publikacji niedostępny do zapisu: $CEL_KATALOG"
# Jawna lista „skrót:nazwa” plików tego wydania (bez latest.json): przenoszone są wyłącznie one, a nie wszystko, co pasuje do .*.nowy.
KOPIE=()
for p in "${PLIKI_DO_WYSLANIA[@]}"; do
  nazwa="$(basename "$p")"
  [[ "$nazwa" =~ ^[A-Za-z0-9._-]+$ ]] || blad "niedozwolona nazwa pliku do publikacji: $nazwa"
  KOPIE+=("$(sha256_pliku "$p"):$nazwa")
done
# Pozostałości po przerwanej publikacji (.*.nowy) usuwamy przed kopiowaniem, żeby nie wpłynęły na to wydanie.
for stary in "$CEL_KATALOG"/.*.nowy; do
  rm -f "$stary" || blad "nie udało się usunąć pliku tymczasowego $stary"
done
for p in "${PLIKI_DO_WYSLANIA[@]}" "$LATEST" "$LATEST.minisig"; do
  cp "$p" "$CEL_KATALOG/.$(basename "$p").nowy" || blad "kopiowanie nieudane: $p"
done
# 1. wytwory pod docelowymi nazwami (latest.json jeszcze stary): najpierw kontrola SHA-256 każdego pliku z listy, potem mv
for wpis in "${KOPIE[@]}"; do
  skrot="${wpis%%:*}"
  nazwa="${wpis#*:}"
  [ -f "$CEL_KATALOG/.$nazwa.nowy" ] || blad "brak skopiowanego pliku .$nazwa.nowy (latest.json NIE został przełączony)"
  [ "$(sha256_pliku "$CEL_KATALOG/.$nazwa.nowy")" = "$skrot" ] || blad "skrót SHA-256 ≠ po kopiowaniu: $nazwa (latest.json NIE został przełączony)"
done
for wpis in "${KOPIE[@]}"; do
  nazwa="${wpis#*:}"
  mv -f "$CEL_KATALOG/.$nazwa.nowy" "$CEL_KATALOG/$nazwa"
done

info "kontrola wytworów przez HTTPS przed przełączeniem latest.json"
POBRANE="$(mktemp -d)"
trap 'rm -rf "$POBRANE"' EXIT
while IFS=$'\t' read -r plik sha; do
  kod="$(curl -s -o "$POBRANE/$plik" -w '%{http_code}' --max-time 300 "$ADRES/$plik")"
  [ "$kod" = 200 ] || blad "$ADRES/$plik → HTTP $kod (latest.json NIE został przełączony)"
  [ "$(sha256_pliku "$POBRANE/$plik")" = "$sha" ] || blad "skrót pobranego $plik ≠ latest.json (latest.json NIE został przełączony)"
  info "   $ADRES/$plik → 200, SHA-256 zgodny"
done < <(jq -r '.pliki[] | [.plik, .sha256] | @tsv' "$LATEST")

# 2. przełączenie latest.json (poprzedni zostaje jako *.poprzedni)
for f in latest.json latest.json.minisig; do
  [ ! -f "$CEL_KATALOG/$f" ] || cp -p "$CEL_KATALOG/$f" "$CEL_KATALOG/$f.poprzedni"
done
mv -f "$CEL_KATALOG/.latest.json.minisig.nowy" "$CEL_KATALOG/latest.json.minisig"
mv -f "$CEL_KATALOG/.latest.json.nowy" "$CEL_KATALOG/latest.json"

info "kontrola latest.json po publikacji (HTTPS, podpis)"
for a in latest.json latest.json.minisig; do
  kod="$(curl -s -o "$POBRANE/$a" -w '%{http_code}' --max-time 60 "$ADRES/$a")"
  [ "$kod" = 200 ] || blad "$ADRES/$a → HTTP $kod"
  info "   $ADRES/$a → 200"
done
cmp -s "$POBRANE/latest.json" "$LATEST" || blad "pobrany latest.json różni się od wysłanego"
sprawdz_minisign "$POBRANE/latest.json" "$POBRANE/latest.json.minisig"
info "wydanie $WER opublikowane: skróty zgodne z latest.json, podpis minisign poprawny"
