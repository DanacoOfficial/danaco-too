#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/build-extension.sh
# Responsibility:   Implements build-extension.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Budowa wydania rozszerzenia przeglądarki (Manifest V3, apps/extension): ZIP-y Chromium i Firefox (esbuild, bez eval) + SHA-256.
#   tools/release/build-extension.sh
# Wynik: <RESULT>/<version>/danaco-too-extension-<version>.zip (Chromium: Chrome, Edge)
#        <RESULT>/<version>/danaco-too-extension-firefox-<version>.zip (Firefox)
#        + .sha256 + .manifest.json każdego.
# Rozszerzenie nie ma podpisu własnego (CRX po sprawdzeniu zarządzania DANACO-OFFICIAL, Firefox: podpis AMO);
# integralność daje minisign w publish.sh.
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

required_items pnpm node jq sha256sum unzip
bash "$ROOT/tools/release/version.sh" check

VERSION="$(version)"
DIRECTORY="$(version_directory)"
APP="$ROOT/apps/extension"

info "rozszerzenie $VERSION: pnpm install, testy jednostkowe, typecheck, budowa i paczki (Chromium, Firefox)"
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

package_extension() { # cel (chromium|firefox) plik_docelowy nazwa_czytelna
  local target="$1" file="$2" name="$3"
  cp -f "$APP/out/danaco-too-$target-$VERSION.zip" "$file"
  unzip -tq "$file" > /dev/null || error "ZIP uszkodzony: $file"
  [ "$(unzip -p "$file" manifest.json | jq -r .version)" = "$VERSION" ] || error "wersja w manifest.json ≠ $VERSION ($target)"
  [ "$(file_size "$file")" -le "$EXTENSION_ZIP_BUDGET" ] || error "ZIP przekracza budżet $EXTENSION_ZIP_BUDGET B ($target)"
  write_manifest "$file" "$name" false "brak (paczka rozwojowa; integralność: minisign latest.json)"
  write_sha256 "$file"
  info "gotowe: $file ($(file_size "$file") B)"
}

package_extension chromium "$DIRECTORY/danaco-too-extension-$VERSION.zip" "Rozszerzenie przeglądarki (ZIP)"
package_extension firefox "$DIRECTORY/danaco-too-extension-firefox-$VERSION.zip" "Rozszerzenie przeglądarki — Firefox (ZIP)"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
