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

required_items pnpm node jq sha256sum unzip
bash "$ROOT/tools/release/version.sh" sprawdz

WER="$(version)"
DIRECTORY="$(version_directory)"
APP="$ROOT/apps/extension"

info "rozszerzenie $WER: pnpm install, testy jednostkowe, typecheck, budowa i paczki (Chromium, Firefox)"
(
  cd "$APP" && pnpm install --frozen-lockfile
  pnpm run test || error "testy jednostkowe rozszerzenia nie przechodzą (pnpm --dir apps/extension run test)"
  if [ -x node_modules/.bin/tsc ]; then
    pnpm run typecheck || error "typecheck rozszerzenia nie przechodzi (pnpm --dir apps/extension run typecheck)"
  else
    info "typescript niedostępny w apps/extension/node_modules — typecheck pominięty"
  fi
  pnpm run pack
)

issue() { # cel (chromium|firefox) plik_docelowy nazwa_czytelna
  local target="$1" file="$2" name="$3"
  cp -f "$APP/out/danaco-too-$target-$WER.zip" "$file"
  unzip -tq "$file" > /dev/null || error "ZIP uszkodzony: $file"
  [ "$(unzip -p "$file" manifest.json | jq -r .version)" = "$WER" ] || error "wersja w manifest.json ≠ $WER ($target)"
  [ "$(file_size "$file")" -le "$EXTENSION_ZIP_BUDGET" ] || error "ZIP przekracza budżet $EXTENSION_ZIP_BUDGET B ($target)"
  zapisz_manifest "$file" "$name" false "brak (paczka rozwojowa; integralność: minisign latest.json)"
  zapisz_sha256 "$file"
  info "gotowe: $file ($(file_size "$file") B)"
}

issue chromium "$DIRECTORY/danaco-too-extension-$WER.zip" "Rozszerzenie przeglądarki (ZIP)"
issue firefox "$DIRECTORY/danaco-too-extension-firefox-$WER.zip" "Rozszerzenie przeglądarki — Firefox (ZIP)"
