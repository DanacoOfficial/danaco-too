#!/usr/bin/env bash
# Budowa wydania rozszerzenia przeglądarki (Manifest V3, apps/extension): ZIP-y Chromium i Firefox (esbuild, bez eval) + SHA-256.
#   tools/release/build-extension.sh
# Wynik: <WYNIK>/<wersja>/danaco-too-extension-<wersja>.zip (Chromium: Chrome, Edge)
#        <WYNIK>/<wersja>/danaco-too-extension-firefox-<wersja>.zip (Firefox)
#        + .sha256 + .manifest.json każdego.
# Rozszerzenie nie ma podpisu własnego (CRX po sprawdzeniu zarządzania PC-ADMIN, Firefox: podpis AMO);
# integralność daje minisign w publish.sh.
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

potrzebne pnpm node jq sha256sum unzip
bash "$KORZEN/tools/release/wersja.sh" sprawdz

WER="$(wersja)"
KATALOG="$(katalog_wersji)"
APLIKACJA="$KORZEN/apps/extension"

info "rozszerzenie $WER: pnpm install, budowa i paczki (Chromium, Firefox)"
( cd "$APLIKACJA" && pnpm install --frozen-lockfile && pnpm run pack )

wydaj() { # cel (chromium|firefox) plik_docelowy nazwa_czytelna
  local cel="$1" plik="$2" nazwa="$3"
  cp -f "$APLIKACJA/out/danaco-too-$cel-$WER.zip" "$plik"
  unzip -tq "$plik" > /dev/null || blad "ZIP uszkodzony: $plik"
  [ "$(unzip -p "$plik" manifest.json | jq -r .version)" = "$WER" ] || blad "wersja w manifest.json ≠ $WER ($cel)"
  [ "$(rozmiar_pliku "$plik")" -le 512000 ] || blad "ZIP przekracza budżet 500 KB ($cel)"
  zapisz_manifest "$plik" "$nazwa" false "brak (paczka rozwojowa; integralność: minisign latest.json)"
  zapisz_sha256 "$plik"
  info "gotowe: $plik ($(rozmiar_pliku "$plik") B)"
}

wydaj chromium "$KATALOG/danaco-too-extension-$WER.zip" "Rozszerzenie przeglądarki (ZIP)"
wydaj firefox "$KATALOG/danaco-too-extension-firefox-$WER.zip" "Rozszerzenie przeglądarki — Firefox (ZIP)"
