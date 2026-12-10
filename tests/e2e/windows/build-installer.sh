#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/e2e/windows/build-installer.sh
# Responsibility:   Builds the test variant of the Windows installer for the acceptance scenarios.
# Dependencies:     pnpm, tauri, cargo-xwin, jq
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
# Skrypt buduje krzyżowo wariant testowy instalatora NSIS klienta Windows. Wariant różni się od wydania dostępem do rdzenia
# zastępczego na 127.0.0.1 maszyny `windows`, bo maszyna nie widzi serwera: polityka CSP dopuszcza 127.0.0.1, a dodatkowe
# uprawnienie `e2e-core-http` rozszerza zakres pluginu HTTP okna głównego (wydanie dopuszcza wyłącznie rdzeń produkcyjny).
#   tests/e2e/windows/build-installer.sh <katalog wyniku>
# Wynik: <katalog wyniku>/Danaco-Too-e2e-setup.exe. Wydanie buduje tools/release/build-windows.sh z niezmienioną polityką.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
# shellcheck source=tools/config.sh
. "$ROOT/tools/config.sh" || exit 2
RESULT="${1:?podaj katalog wyniku}"
mkdir -p "$RESULT"

CONFIG="$ROOT/apps/windows/src-tauri/tauri.conf.json"
CSP="$(jq -er '.app.security.csp' "$CONFIG")"
TEST_CSP="${CSP/connect-src /connect-src http://127.0.0.1:* ws://127.0.0.1:* }"
[ "$TEST_CSP" != "$CSP" ] || { echo "build-installer: brak dyrektywy connect-src w $CONFIG" >&2; exit 1; }

(cd "$ROOT" && pnpm install --frozen-lockfile && pnpm --filter @danaco-too/windows run build)
(cd "$ROOT/apps/windows/src-tauri" \
  && tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis \
       --config "$(jq -cn --arg csp "$TEST_CSP" '{app: {security: {csp: $csp, capabilities: ["default", "core-http",
         {identifier: "e2e-core-http", windows: ["main"], permissions: [{identifier: "http:default", allow: [{url: "http://127.0.0.1:*/*"}]}]}]}}}')")

ARTIFACT="$(find "$ROOT/target/x86_64-pc-windows-msvc/release/bundle/nsis" -name '*_x64-setup.exe' -newer "$CONFIG" | head -n1)"
[ -n "$ARTIFACT" ] || { echo "build-installer: tauri nie wytworzył instalatora NSIS" >&2; exit 1; }
cp -f "$ARTIFACT" "$RESULT/Danaco-Too-e2e-setup.exe"
echo "build-installer: $RESULT/Danaco-Too-e2e-setup.exe"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
