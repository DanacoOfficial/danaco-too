#!/usr/bin/env bash
# Budowa wydania rozszerzenia przeglądarki (Manifest V3): ZIP (esbuild, bez eval) + skrót SHA-256.
#   tools/release/build-extension.sh
# Wynik: <WYNIK>/<wersja>/danaco-too-extension-<wersja>.zip + .sha256 + .manifest.json.
# Rozszerzenie nie ma podpisu własnego (CRX po sprawdzeniu zarządzania PC-ADMIN); integralność daje minisign w publish.sh.
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

potrzebne pnpm node jq sha256sum unzip
bash "$KORZEN/tools/release/wersja.sh" sprawdz

WER="$(wersja)"
KATALOG="$(katalog_wersji)"
CEL="$KATALOG/danaco-too-extension-$WER.zip"

info "rozszerzenie $WER: pnpm install, pack (tokeny z packages/typescript/design-tokens/dist — świeżość pilnuje ladder fast)"
( cd "$KORZEN/apps/browser-extension" && pnpm install --frozen-lockfile && pnpm run pack )

cp -f "$KORZEN/apps/browser-extension/out/danaco-too-extension-$WER.zip" "$CEL"
unzip -tq "$CEL" > /dev/null || blad "ZIP uszkodzony: $CEL"
[ "$(unzip -p "$CEL" manifest.json | jq -r .version)" = "$WER" ] || blad "wersja w manifest.json ≠ $WER"
[ "$(rozmiar_pliku "$CEL")" -le 512000 ] || blad "ZIP przekracza budżet 500 KB"

zapisz_manifest "$CEL" "Rozszerzenie przeglądarki (ZIP)" false "brak (paczka rozwojowa; integralność: minisign latest.json)"
zapisz_sha256 "$CEL"
info "gotowe: $CEL ($(rozmiar_pliku "$CEL") B)"
