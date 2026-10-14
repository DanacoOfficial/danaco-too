#!/usr/bin/env bash
# Publikacja wydania Danaco Too: podpis minisign wytworów i latest.json, kopia na danaco-server, kontrola przez HTTPS.
#   tools/release/publish.sh [--sucho]
#   --sucho   tylko weryfikacja i generacja latest.json w katalogu wytworów, bez wysyłki
# Wejście: <WYNIK>/<wersja>/*.manifest.json (zapisują je build-android.sh, build-windows.sh, build-extension.sh).
# Wysyłka: scp jako admin do katalogu public-releases na danaco-server (plik tymczasowy, potem mv; latest.json na końcu).
# Przed nadpisaniem poprzedni latest.json zostaje jako latest.json.poprzedni (powrót: docs/runbooks/wydanie.md).
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

SUCHO=0
[ "${1:-}" = "--sucho" ] && SUCHO=1

SERWER="${DANACO_TOO_SERWER_WYDAN:-danaco-server}"
CEL_KATALOG="${DANACO_TOO_KATALOG_WYDAN:-/danaco-server/danaco-projects/danaco-too/environments/production/data/public-releases}"
ADRES="${DANACO_TOO_ADRES_WYDAN:-https://too.danaco-group.pl/releases}"
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=10)
SCP=(scp -q -o BatchMode=yes -o ConnectTimeout=10)

potrzebne jq sha256sum python3 curl
[ "$SUCHO" -eq 1 ] || potrzebne ssh scp
bash "$KORZEN/tools/release/wersja.sh" sprawdz > /dev/null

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
jq -s --arg wersja "$WER" --arg data "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  '{wersja:$wersja, data:$data, pliki:(sort_by(.nazwa))}' "${WPISY[@]}" > "$LATEST"
rm -f "${WPISY[@]}"
podpisz_minisign "$LATEST" "wersja:$WER plik:latest.json"
sprawdz_minisign "$LATEST"
info "latest.json podpisany minisign (klucz publiczny: $(sed -n 2p "$KLUCZ_PUBLICZNY" | cut -c1-12)…)"

if [ "$SUCHO" -eq 1 ]; then
  info "--sucho: bez wysyłki; wytwory w $KATALOG"
  exit 0
fi

info "wysyłka na $SERWER:$CEL_KATALOG"
"${SSH[@]}" "$SERWER" "test -d '$CEL_KATALOG' && test -w '$CEL_KATALOG'" || blad "katalog docelowy niedostępny do zapisu na $SERWER"
for p in "${PLIKI_DO_WYSLANIA[@]}" "$LATEST" "$LATEST.minisig"; do
  "${SCP[@]}" "$p" "$SERWER:$CEL_KATALOG/.$(basename "$p").nowy"
done
"${SSH[@]}" "$SERWER" bash -s -- "$CEL_KATALOG" << 'ZDALNIE'
set -euo pipefail
cd "$1"
for f in latest.json latest.json.minisig; do [ ! -f "$f" ] || cp -p "$f" "$f.poprzedni"; done
for n in .*.nowy; do
  case "$n" in .latest.json.nowy | .latest.json.minisig.nowy) continue ;; esac
  mv -f "$n" "${n#.}"
done
mv -f .latest.json.minisig.nowy latest.json.minisig
mv -f .latest.json.nowy latest.json
ZDALNIE

info "kontrola po publikacji (HTTPS, skróty, podpis)"
POBRANE="$(mktemp -d)"
trap 'rm -rf "$POBRANE"' EXIT
adresy=(latest.json latest.json.minisig)
while IFS= read -r nazwa; do adresy+=("$nazwa"); done < <(jq -r '.pliki[].plik' "$LATEST")
for a in "${adresy[@]}"; do
  kod="$(curl -s -o "$POBRANE/$a" -w '%{http_code}' --max-time 120 "$ADRES/$a")"
  [ "$kod" = 200 ] || blad "$ADRES/$a → HTTP $kod"
  info "   $ADRES/$a → 200"
done
while IFS=$'\t' read -r plik sha; do
  [ "$(sha256_pliku "$POBRANE/$plik")" = "$sha" ] || blad "skrót pobranego $plik ≠ latest.json"
done < <(jq -r '.pliki[] | [.plik, .sha256] | @tsv' "$POBRANE/latest.json")
cmp -s "$POBRANE/latest.json" "$LATEST" || blad "pobrany latest.json różni się od wysłanego"
sprawdz_minisign "$POBRANE/latest.json" "$POBRANE/latest.json.minisig"
info "wydanie $WER opublikowane: skróty zgodne z latest.json, podpis minisign poprawny"
