#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Budżety rozmiaru paczek: APK arm64 ≤ 25 MB (uniwersalny ≤ 45 MB), NSIS ≤ 15 MB,
# ZIP rozszerzenia ≤ BUDZET_ZIP_ROZSZERZENIA (tools/release/lib.sh, 500 KB).
#   tests/performance/size_budgets.sh [--wymagaj] [katalog_wytworow]
# Bez katalogu szuka wytworów BIEŻĄCEJ wersji (contracts/schemas/version.json): w apps/ (wyniki budowy, np. apps/extension/out)
# i w artifacts/release/<wersja>/ (wydanie z tools/release/build-*.sh). Z katalogiem — w całym katalogu.
# Szuka: *.apk, bundle/nsis/*.exe oraz danaco-too-*-<wersja>.zip (rozszerzenie: ZIP Chromium i Firefox).
# Brak wytworu = POMINIĘTO (kod 0), chyba że podano --wymagaj (ladder release): wtedy brak jakichkolwiek wytworów to błąd.
# Wytwór ponad budżet = kod 1.
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# shellcheck source=tools/release/lib.sh
. "$ROOT/tools/release/lib.sh"
REQUIRE=0
SEARCH=()
for argument in "$@"; do
  case "$argument" in
    --wymagaj) REQUIRE=1 ;;
    *) SEARCH+=("$argument") ;;
  esac
done
WER="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT/contracts/schemas/version.json" | head -n1)"
[ -n "$WER" ] || { echo "[BŁĄD] brak wersji w contracts/schemas/version.json" >&2; exit 2; }
[ "${#SEARCH[@]}" -gt 0 ] || SEARCH=("$ROOT/apps" "$ROOT/artifacts/release/$WER")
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
    *arm64*) sprawdz "APK arm64" "$file" $((25 * 1024 * 1024)) ;;
    *universal* | *uniwersal*) sprawdz "APK uniwersalny" "$file" $((45 * 1024 * 1024)) ;;
    *debug*) printf '   [POMINIĘTO] %s (version debug nie podlega budżetowi)\n' "$file" ;;
    *) sprawdz "APK (traktowany jak arm64)" "$file" $((25 * 1024 * 1024)) ;;
  esac
done < <(search -name '*.apk')

printf '== instalator NSIS\n'
while IFS= read -r file; do
  [ -n "$file" ] || continue
  found=1
  sprawdz "NSIS" "$file" $((15 * 1024 * 1024))
done < <(search -path '*bundle/nsis/*.exe')

printf '== ZIP rozszerzenia (version %s)\n' "$WER"
while IFS= read -r file; do
  [ -n "$file" ] || continue
  found=1
  sprawdz "ZIP rozszerzenia" "$file" "$EXTENSION_ZIP_BUDGET"
done < <(search -name "danaco-too-*-$WER.zip")

if [ "$found" -ne 1 ]; then
  if [ "$REQUIRE" -eq 1 ]; then
    echo "   [BŁĄD] brak wytworów (APK, NSIS, ZIP) wersji $WER w: ${SEARCH[*]} — zbuduj je (tools/release/build-*.sh)"
    STATUS=1
  else
    echo "   [POMINIĘTO] brak wytworów (APK, NSIS, ZIP) wersji $WER w: ${SEARCH[*]} — budżety włączają się po zbudowaniu klientów"
  fi
fi
[ "$STATUS" -eq 0 ] && echo "budżety rozmiaru: OK" || echo "budżety rozmiaru: BŁĄD"
exit "$STATUS"
