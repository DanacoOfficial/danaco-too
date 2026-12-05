#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/build-android.sh
# Responsibility:   Implements build-android.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Budowa wydania Androida: assembleRelease → zipalign → apksigner sign (keystore z sekretów) → apksigner verify.
#   tools/release/build-android.sh
# Wynik: <RESULT>/<version>/danaco-too-<version>.apk + .manifest.json (+ .sha256). Wersja: contracts/schemas/version.json
# (apps/android/app/build.gradle.kts czyta ten sam plik). Tylko danaco-nexus; hasła keystore czyta z pliku .pass
# (zmienne STOREPASS i KEYPASS) i przekazuje apksignerowi przez środowisko — nie trafiają do wiersza poleceń ani na ekran.
set -euo pipefail
# shellcheck source=tools/release/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

required_items gradle apksigner zipalign jq sha256sum
require_readable "$KEYSTORE"; require_readable "$KEYSTORE_PASSWORD"

VERSION="$(version)"
DIRECTORY="$(version_directory)"
TARGET="$DIRECTORY/danaco-too-$VERSION.apk"
WORKING="$(mktemp -d)"
trap 'rm -rf "$WORKING"' EXIT

info "Android $VERSION (versionCode $(version_code)): assembleRelease"
( cd "$ROOT/apps/android" && gradle --no-daemon -q assembleRelease )
UNSIGNED="$(find "$ROOT/apps/android/app/build/outputs/apk/release" -name '*.apk' | head -n1)"
[ -n "$UNSIGNED" ] || error "gradle nie wytworzył APK release"

info "zipalign (4 B; biblioteki .so na granicy strony 16 KB)"
zipalign -f -P 16 4 "$UNSIGNED" "$WORKING/wyrownany.apk"
zipalign -c -P 16 4 "$WORKING/wyrownany.apk" || error "zipalign -c: APK niewyrównany"

info "apksigner sign (alias $ALIAS_KEYSTORE, schematy v2 i v3)"
(
  set -a
  # shellcheck disable=SC1090
  . "$KEYSTORE_PASSWORD"
  set +a
  export STOREPASS KEYPASS
  apksigner sign --ks "$KEYSTORE" --ks-key-alias "$ALIAS_KEYSTORE" \
    --ks-pass env:STOREPASS --key-pass env:KEYPASS \
    --v2-signing-enabled true --v3-signing-enabled true \
    --out "$TARGET" "$WORKING/wyrownany.apk"
)
rm -f "$TARGET.idsig"

info "apksigner verify"
VERIFICATION="$(apksigner verify --verbose --print-certs "$TARGET")"
printf '%s\n' "$VERIFICATION" | grep -E 'Verifies|v2 scheme|v3 scheme|certificate SHA-256 digest' | sed 's/^/   /'
printf '%s\n' "$VERIFICATION" | grep -q '^Verifies' || error "apksigner verify: brak potwierdzenia"
printf '%s\n' "$VERIFICATION" | grep -q 'CN=Danaco Too' || error "APK nie jest podpisany kluczem wydania (CN=Danaco Too)"

write_manifest "$TARGET" "Android (APK)" true "apksigner v2+v3, keystore $ALIAS_KEYSTORE"
write_sha256 "$TARGET"
info "gotowe: $TARGET ($(file_size "$TARGET") B)"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
