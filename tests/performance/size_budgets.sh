#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/performance/size_budgets.sh
# Responsibility:   Implements size_budgets.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
# Budżety rozmiaru paczek: APK arm64 ≤ 25 MB (uniwersalny ≤ 45 MB), NSIS ≤ 15 MB, MSI ≤ 15 MB,
# ZIP rozszerzenia ≤ DANACO_TOO_EXTENSION_ZIP_BUDGET (tools/config.sh, 500 KB).
#   tests/performance/size_budgets.sh [--require] [artifacts_directory]
# Bez katalogu szuka wytworów BIEŻĄCEJ wersji (contracts/schemas/version.json): w apps/ (wyniki budowy, np. apps/extension/out)
# i w artifacts/release/<version>/ (wydanie z tools/release/build-*.sh). Z katalogiem — w całym katalogu.
# Szuka: *.apk, bundle/nsis/*.exe, Danaco-Too_<version>_x64-setup.exe, bundle/msi/*.msi, Danaco-Too_<version>_x64_pl-PL.msi oraz ZIP rozszerzenia Chromium i Firefox (danaco-too-extension*-<version>.zip, danaco-too-chromium-<version>.zip, danaco-too-firefox-<version>.zip).
# Brak wytworu = POMINIĘTO (kod 0), chyba że podano --require (ladder release): wtedy brak jakichkolwiek wytworów to błąd.
# Wytwór ponad budżet = kod 1.
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# shellcheck source=tools/release/lib.sh
. "$ROOT/tools/release/lib.sh"
REQUIRE=0
SEARCH=()
for argument in "$@"; do
  case "$argument" in
    --require) REQUIRE=1 ;;
    *) SEARCH+=("$argument") ;;
  esac
done
VERSION="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT/contracts/schemas/version.json" | head -n1)"
[ -n "$VERSION" ] || { echo "[BŁĄD] brak wersji w contracts/schemas/version.json" >&2; exit 2; }
[ "${#SEARCH[@]}" -gt 0 ] || SEARCH=("$ROOT/apps" "$ROOT/artifacts/release/$VERSION")
ROOTS=()
for directory in "${SEARCH[@]}"; do
  [ -d "$directory" ] && ROOTS+=("$directory")
done
STATUS=0
SKIPPED=(-not -path '*/node_modules/*' -not -path '*/.git/*' -not -path '*/.venv/*')

search() { # argumenty find (bez katalogów)
  [ "${#ROOTS[@]}" -gt 0 ] || return 0
  find "${ROOTS[@]}" "$@" "${SKIPPED[@]}" 2> /dev/null
}
size_b() { stat -c %s "$1"; }
check() { # nazwa plik limit_bajtow
  local size
  size="$(size_b "$2")"
  if [ "$size" -le "$3" ]; then
    printf '   [OK] %s: %s B (limit %s B) — %s\n' "$1" "$size" "$3" "$2"
  else
    printf '   [BŁĄD] %s: %s B przekracza limit %s B — %s\n' "$1" "$size" "$3" "$2"
    STATUS=1
  fi
}
found=0

printf '== APK\n'
while IFS= read -r file; do
  [ -n "$file" ] || continue
  found=1
  case "$file" in
    *arm64*) check "APK arm64" "$file" $((25 * 1024 * 1024)) ;;
    *universal*) check "APK uniwersalny" "$file" $((45 * 1024 * 1024)) ;;
    *debug*) printf '   [POMINIĘTO] %s (wersja debug nie podlega budżetowi)\n' "$file" ;;
    *) check "APK (traktowany jak arm64)" "$file" $((25 * 1024 * 1024)) ;;
  esac
done < <(search -name '*.apk')

printf '== instalator NSIS\n'
while IFS= read -r file; do
  [ -n "$file" ] || continue
  found=1
  check "NSIS" "$file" $((15 * 1024 * 1024))
# Instalator jest wynikiem budowy Tauri (bundle/nsis) albo plikiem wydania w artifacts/release (Danaco-Too_<wersja>_x64-setup.exe).
done < <(search \( -path '*bundle/nsis/*.exe' -o -name "Danaco-Too_${VERSION}_x64-setup.exe" \))

printf '== instalator MSI\n'
while IFS= read -r file; do
  [ -n "$file" ] || continue
  found=1
  check "MSI" "$file" $((15 * 1024 * 1024))
# Instalator MSI powstaje w maszynie strefy windows (tools/release/build-windows-msi.sh), więc zwykle jest tylko w artifacts/release.
done < <(search \( -path '*bundle/msi/*.msi' -o -name "Danaco-Too_${VERSION}_x64_pl-PL.msi" \))

printf '== ZIP rozszerzenia (wersja %s)\n' "$VERSION"
while IFS= read -r file; do
  [ -n "$file" ] || continue
  found=1
  check "ZIP rozszerzenia" "$file" "$DANACO_TOO_EXTENSION_ZIP_BUDGET"
# Paczka klienta webowego (danaco-too-web-<wersja>.zip) nie jest rozszerzeniem i nie podlega temu budżetowi.
done < <(search \( -name "danaco-too-extension*-$VERSION.zip" -o -name "danaco-too-chromium-$VERSION.zip" -o -name "danaco-too-firefox-$VERSION.zip" \))

if [ "$found" -ne 1 ]; then
  if [ "$REQUIRE" -eq 1 ]; then
    echo "   [BŁĄD] brak wytworów (APK, NSIS, ZIP) wersji $VERSION w: ${SEARCH[*]} — zbuduj je (tools/release/build-*.sh)"
    STATUS=1
  else
    echo "   [POMINIĘTO] brak wytworów (APK, NSIS, ZIP) wersji $VERSION w: ${SEARCH[*]} — budżety włączają się po zbudowaniu klientów"
  fi
fi
[ "$STATUS" -eq 0 ] && echo "budżety rozmiaru: OK" || echo "budżety rozmiaru: BŁĄD"
exit "$STATUS"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
