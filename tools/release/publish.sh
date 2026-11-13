#!/usr/bin/env bash
# Publikacja wydania Danaco Too: podpis minisign wytworów i latest.json, kopia na danaco-server, kontrola przez HTTPS.
#   tools/release/publish.sh [--sucho] [--dolacz]
#   --sucho   tylko weryfikacja i generacja latest.json w katalogu wytworów, bez wysyłki
#   --dolacz  wydanie częściowe: do latest.json trafiają też bez zmian wpisy z opublikowanego latest.json dla składników,
#             których nie ma w tym wydaniu (np. tylko APK; Windows i rozszerzenie zostają przy swojej wersji)
# Wejście: <WYNIK>/<wersja>/*.manifest.json (zapisują je build-android.sh, build-windows.sh, build-extension.sh).
# Wysyłka: scp jako admin do katalogu public-releases na danaco-server (plik tymczasowy, potem mv; latest.json na końcu).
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
  info "--sucho: bez wysyłki; wytwory w $KATALOG"
  exit 0
fi

info "wysyłka na $SERWER:$CEL_KATALOG"
"${SSH[@]}" "$SERWER" "test -d '$CEL_KATALOG' && test -w '$CEL_KATALOG'" || blad "katalog docelowy niedostępny do zapisu na $SERWER"
# Jawna lista „skrót:nazwa” plików tego wydania (bez latest.json): zdalny skrypt przenosi wyłącznie je (ustalenie „Zdalny krok przenosi wszystkie .*.nowy”), a nie wszystko, co pasuje do .*.nowy.
# Nazwy trafiają do powłoki zdalnej, więc dopuszczamy tylko bezpieczny zestaw znaków.
WYSYLKA=()
for p in "${PLIKI_DO_WYSLANIA[@]}"; do
  nazwa="$(basename "$p")"
  [[ "$nazwa" =~ ^[A-Za-z0-9._-]+$ ]] || blad "niedozwolona nazwa pliku do wysyłki: $nazwa"
  WYSYLKA+=("$(sha256_pliku "$p"):$nazwa")
done
# Pozostałości po przerwanej wysyłce (.*.nowy) usuwamy przed wysyłką, żeby nie wpłynęły na to wydanie.
"${SSH[@]}" "$SERWER" "cd '$CEL_KATALOG' && rm -f .*.nowy" || blad "nie udało się wyczyścić plików tymczasowych (.*.nowy) na $SERWER"
for p in "${PLIKI_DO_WYSLANIA[@]}" "$LATEST" "$LATEST.minisig"; do
  "${SCP[@]}" "$p" "$SERWER:$CEL_KATALOG/.$(basename "$p").nowy"
done
# 1. wytwory pod docelowymi nazwami (latest.json jeszcze stary): najpierw sha256sum na serwerze dla każdego pliku z listy, potem mv
"${SSH[@]}" "$SERWER" bash -s -- "$CEL_KATALOG" "${WYSYLKA[@]}" << 'ZDALNIE' || blad "kontrola lub przeniesienie wytworów na $SERWER nieudane (latest.json NIE został przełączony)"
set -euo pipefail
cd "$1"
shift
for wpis in "$@"; do
  skrot="${wpis%%:*}"
  nazwa="${wpis#*:}"
  [ -f ".$nazwa.nowy" ] || { echo "brak przesłanego pliku .$nazwa.nowy" >&2; exit 1; }
  printf '%s  %s\n' "$skrot" ".$nazwa.nowy" | sha256sum -c --quiet - || { echo "skrót SHA-256 ≠ po wysyłce: $nazwa" >&2; exit 1; }
done
for wpis in "$@"; do
  nazwa="${wpis#*:}"
  mv -f ".$nazwa.nowy" "$nazwa"
done
ZDALNIE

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
"${SSH[@]}" "$SERWER" bash -s -- "$CEL_KATALOG" << 'ZDALNIE'
set -euo pipefail
cd "$1"
for f in latest.json latest.json.minisig; do [ ! -f "$f" ] || cp -p "$f" "$f.poprzedni"; done
mv -f .latest.json.minisig.nowy latest.json.minisig
mv -f .latest.json.nowy latest.json
ZDALNIE

info "kontrola latest.json po publikacji (HTTPS, podpis)"
for a in latest.json latest.json.minisig; do
  kod="$(curl -s -o "$POBRANE/$a" -w '%{http_code}' --max-time 60 "$ADRES/$a")"
  [ "$kod" = 200 ] || blad "$ADRES/$a → HTTP $kod"
  info "   $ADRES/$a → 200"
done
cmp -s "$POBRANE/latest.json" "$LATEST" || blad "pobrany latest.json różni się od wysłanego"
sprawdz_minisign "$POBRANE/latest.json" "$POBRANE/latest.json.minisig"
info "wydanie $WER opublikowane: skróty zgodne z latest.json, podpis minisign poprawny"
