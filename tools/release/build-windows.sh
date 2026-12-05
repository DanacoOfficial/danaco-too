#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/build-windows.sh
# Responsibility:   Implements build-windows.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Budowa wydania Windows: instalator NSIS (Tauri 2) krzyżowo na danaco-nexus (cargo-xwin, host Linux).
#   tools/release/build-windows.sh
# Podpis Windows (Authenticode) nie jest wykonywany: manifest wytworu ma `signed:false`.
# Wynik: <RESULT>/<version>/Danaco-Too_<version>_x64-setup.exe + .manifest.json (+ .sha256).
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

required_items pnpm tauri cargo jq sha256sum file
bash "$ROOT/tools/release/version.sh" check

VERSION="$(version)"
DIRECTORY="$(version_directory)"
TARGET="$DIRECTORY/Danaco-Too_${VERSION}_x64-setup.exe"

info "Windows $VERSION: pnpm install i front (tsc + vite)"
( cd "$ROOT" && pnpm install --frozen-lockfile && pnpm --filter @danaco-too/windows run build )

info "Windows $VERSION: tauri build (NSIS, cargo-xwin, x86_64-pc-windows-msvc), bez podpisu"
( cd "$ROOT/apps/windows/src-tauri" \
  && tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis \
       --config "{\"version\":\"$VERSION\"}" )

ARTIFACT="$(find "$ROOT/target/x86_64-pc-windows-msvc/release/bundle/nsis" -name "*_${VERSION}_x64-setup.exe" | head -n1)"
[ -n "$ARTIFACT" ] || error "tauri nie wytworzył instalatora NSIS w wersji $VERSION"
cp -f "$ARTIFACT" "$TARGET"

file -b "$TARGET" | grep -q 'PE32' || error "wytwór nie jest plikiem PE: $TARGET"
write_manifest "$TARGET" "Windows (instalator NSIS)" false "brak (bez Authenticode)"
write_sha256 "$TARGET"
info "gotowe: $TARGET ($(file_size "$TARGET") B), signed:false"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
