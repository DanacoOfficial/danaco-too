#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Budowa wydania Windows: instalator NSIS (Tauri 2) krzyżowo na danaco-nexus (cargo-xwin, host Linux).
#   tools/release/build-windows.sh
# Podpis Windows (Authenticode) nie jest wykonywany: manifest wytworu ma `signed:false`.
# Wynik: <WYNIK>/<wersja>/Danaco-Too_<wersja>_x64-setup.exe + .manifest.json (+ .sha256).
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

potrzebne pnpm tauri cargo jq sha256sum file
bash "$KORZEN/tools/release/version.sh" sprawdz

WER="$(wersja)"
KATALOG="$(katalog_wersji)"
CEL="$KATALOG/Danaco-Too_${WER}_x64-setup.exe"

info "Windows $WER: pnpm install i front (tsc + vite)"
( cd "$KORZEN" && pnpm install --frozen-lockfile && pnpm --filter @danaco-too/windows run build )

info "Windows $WER: tauri build (NSIS, cargo-xwin, x86_64-pc-windows-msvc), bez podpisu"
( cd "$KORZEN/apps/windows/src-tauri" \
  && tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis \
       --config "{\"version\":\"$WER\"}" )

WYTWOR="$(find "$KORZEN/target/x86_64-pc-windows-msvc/release/bundle/nsis" -name "*_${WER}_x64-setup.exe" | head -n1)"
[ -n "$WYTWOR" ] || blad "tauri nie wytworzył instalatora NSIS w wersji $WER"
cp -f "$WYTWOR" "$CEL"

file -b "$CEL" | grep -q 'PE32' || blad "wytwór nie jest plikiem PE: $CEL"
zapisz_manifest "$CEL" "Windows (instalator NSIS)" false "brak (bez Authenticode)"
zapisz_sha256 "$CEL"
info "gotowe: $CEL ($(rozmiar_pliku "$CEL") B), signed:false"
