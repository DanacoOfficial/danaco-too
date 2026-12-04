#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Budowa wydania rozszerzenia przeglądarki (Manifest V3, apps/extension): ZIP-y Chromium i Firefox (esbuild, bez eval) + SHA-256.
#   tools/release/build-extension.sh
# Wynik: <WYNIK>/<wersja>/danaco-too-extension-<wersja>.zip (Chromium: Chrome, Edge)
#        <WYNIK>/<wersja>/danaco-too-extension-firefox-<wersja>.zip (Firefox)
#        + .sha256 + .manifest.json każdego.
# Rozszerzenie nie ma podpisu własnego (CRX po sprawdzeniu zarządzania DANACO-OFFICIAL, Firefox: podpis AMO);
# integralność daje minisign w publish.sh.
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

potrzebne pnpm node jq sha256sum unzip
bash "$KORZEN/tools/release/version.sh" sprawdz

WER="$(wersja)"
KATALOG="$(katalog_wersji)"
APLIKACJA="$KORZEN/apps/extension"

info "rozszerzenie $WER: pnpm install, testy jednostkowe, typecheck, budowa i paczki (Chromium, Firefox)"
(
  cd "$APLIKACJA" && pnpm install --frozen-lockfile
  pnpm run test || blad "testy jednostkowe rozszerzenia nie przechodzą (pnpm --dir apps/extension run test)"
  if [ -x node_modules/.bin/tsc ]; then
    pnpm run typecheck || blad "typecheck rozszerzenia nie przechodzi (pnpm --dir apps/extension run typecheck)"
  else
    info "typescript niedostępny w apps/extension/node_modules — typecheck pominięty"
  fi
  pnpm run pack
)

wydaj() { # cel (chromium|firefox) plik_docelowy nazwa_czytelna
  local cel="$1" plik="$2" nazwa="$3"
  cp -f "$APLIKACJA/out/danaco-too-$cel-$WER.zip" "$plik"
  unzip -tq "$plik" > /dev/null || blad "ZIP uszkodzony: $plik"
  [ "$(unzip -p "$plik" manifest.json | jq -r .version)" = "$WER" ] || blad "wersja w manifest.json ≠ $WER ($cel)"
  [ "$(rozmiar_pliku "$plik")" -le "$BUDZET_ZIP_ROZSZERZENIA" ] || blad "ZIP przekracza budżet $BUDZET_ZIP_ROZSZERZENIA B ($cel)"
  zapisz_manifest "$plik" "$nazwa" false "brak (paczka rozwojowa; integralność: minisign latest.json)"
  zapisz_sha256 "$plik"
  info "gotowe: $plik ($(rozmiar_pliku "$plik") B)"
}

wydaj chromium "$KATALOG/danaco-too-extension-$WER.zip" "Rozszerzenie przeglądarki (ZIP)"
wydaj firefox "$KATALOG/danaco-too-extension-firefox-$WER.zip" "Rozszerzenie przeglądarki — Firefox (ZIP)"
