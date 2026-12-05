#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Budowa wydania Androida: assembleRelease → zipalign → apksigner sign (keystore z sekretów) → apksigner verify.
#   tools/release/build-android.sh
# Wynik: <WYNIK>/<wersja>/danaco-too-<wersja>.apk + .manifest.json (+ .sha256). Wersja: contracts/schemas/version.json
# (apps/android/app/build.gradle.kts czyta ten sam plik). Tylko danaco-nexus; hasła keystore czyta z pliku .pass
# (zmienne STOREPASS i KEYPASS) i przekazuje apksignerowi przez środowisko — nie trafiają do wiersza poleceń ani na ekran.
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

potrzebne gradle apksigner zipalign jq sha256sum
wymagaj_odczytu "$KEYSTORE"; wymagaj_odczytu "$KEYSTORE_HASLA"

WER="$(wersja)"
KATALOG="$(katalog_wersji)"
CEL="$KATALOG/danaco-too-$WER.apk"
ROBOCZY="$(mktemp -d)"
trap 'rm -rf "$ROBOCZY"' EXIT

info "Android $WER (versionCode $(kod_wersji)): assembleRelease"
( cd "$KORZEN/apps/android" && gradle --no-daemon -q assembleRelease )
NIEPODPISANY="$(find "$KORZEN/apps/android/app/build/outputs/apk/release" -name '*.apk' | head -n1)"
[ -n "$NIEPODPISANY" ] || blad "gradle nie wytworzył APK release"

info "zipalign (4 B; biblioteki .so na granicy strony 16 KB)"
zipalign -f -P 16 4 "$NIEPODPISANY" "$ROBOCZY/wyrownany.apk"
zipalign -c -P 16 4 "$ROBOCZY/wyrownany.apk" || blad "zipalign -c: APK niewyrównany"

info "apksigner sign (alias $ALIAS_KEYSTORE, schematy v2 i v3)"
(
  set -a
  # shellcheck disable=SC1090
  . "$KEYSTORE_HASLA"
  set +a
  export STOREPASS KEYPASS
  apksigner sign --ks "$KEYSTORE" --ks-key-alias "$ALIAS_KEYSTORE" \
    --ks-pass env:STOREPASS --key-pass env:KEYPASS \
    --v2-signing-enabled true --v3-signing-enabled true \
    --out "$CEL" "$ROBOCZY/wyrownany.apk"
)
rm -f "$CEL.idsig"

info "apksigner verify"
WERYFIKACJA="$(apksigner verify --verbose --print-certs "$CEL")"
printf '%s\n' "$WERYFIKACJA" | grep -E 'Verifies|v2 scheme|v3 scheme|certificate SHA-256 digest' | sed 's/^/   /'
printf '%s\n' "$WERYFIKACJA" | grep -q '^Verifies' || blad "apksigner verify: brak potwierdzenia"
printf '%s\n' "$WERYFIKACJA" | grep -q 'CN=Danaco Too' || blad "APK nie jest podpisany kluczem wydania (CN=Danaco Too)"

zapisz_manifest "$CEL" "Android (APK)" true "apksigner v2+v3, keystore $ALIAS_KEYSTORE"
zapisz_sha256 "$CEL"
info "gotowe: $CEL ($(rozmiar_pliku "$CEL") B)"
