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
KORZEN="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# shellcheck source=tools/release/lib.sh
. "$KORZEN/tools/release/lib.sh"
WYMAGAJ=0
SZUKAJ=()
for argument in "$@"; do
  case "$argument" in
    --wymagaj) WYMAGAJ=1 ;;
    *) SZUKAJ+=("$argument") ;;
  esac
done
WER="$(sed -n 's/.*"wersja"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$KORZEN/contracts/schemas/version.json" | head -n1)"
[ -n "$WER" ] || { echo "[BŁĄD] brak wersji w contracts/schemas/version.json" >&2; exit 2; }
[ "${#SZUKAJ[@]}" -gt 0 ] || SZUKAJ=("$KORZEN/apps" "$KORZEN/artifacts/release/$WER")
KORZENIE=()
for katalog in "${SZUKAJ[@]}"; do
  [ -d "$katalog" ] && KORZENIE+=("$katalog")
done
STATUS=0
POMIJANE=(-not -path '*/node_modules/*' -not -path '*/.git/*' -not -path '*/.venv/*')

szukaj() { # argumenty find (bez katalogów)
  [ "${#KORZENIE[@]}" -gt 0 ] || return 0
  find "${KORZENIE[@]}" "$@" "${POMIJANE[@]}" 2> /dev/null
}
rozmiar_b() { stat -c %s "$1"; }
sprawdz() { # nazwa plik limit_bajtow
  local rozmiar
  rozmiar="$(rozmiar_b "$2")"
  if [ "$rozmiar" -le "$3" ]; then
    printf '   [OK] %s: %s B (limit %s B) — %s\n' "$1" "$rozmiar" "$3" "$2"
  else
    printf '   [BŁĄD] %s: %s B przekracza limit %s B — %s\n' "$1" "$rozmiar" "$3" "$2"
    STATUS=1
  fi
}
znaleziono=0

printf '== APK\n'
while IFS= read -r plik; do
  [ -n "$plik" ] || continue
  znaleziono=1
  case "$plik" in
    *arm64*) sprawdz "APK arm64" "$plik" $((25 * 1024 * 1024)) ;;
    *universal* | *uniwersal*) sprawdz "APK uniwersalny" "$plik" $((45 * 1024 * 1024)) ;;
    *debug*) printf '   [POMINIĘTO] %s (wersja debug nie podlega budżetowi)\n' "$plik" ;;
    *) sprawdz "APK (traktowany jak arm64)" "$plik" $((25 * 1024 * 1024)) ;;
  esac
done < <(szukaj -name '*.apk')

printf '== instalator NSIS\n'
while IFS= read -r plik; do
  [ -n "$plik" ] || continue
  znaleziono=1
  sprawdz "NSIS" "$plik" $((15 * 1024 * 1024))
done < <(szukaj -path '*bundle/nsis/*.exe')

printf '== ZIP rozszerzenia (wersja %s)\n' "$WER"
while IFS= read -r plik; do
  [ -n "$plik" ] || continue
  znaleziono=1
  sprawdz "ZIP rozszerzenia" "$plik" "$BUDZET_ZIP_ROZSZERZENIA"
done < <(szukaj -name "danaco-too-*-$WER.zip")

if [ "$znaleziono" -ne 1 ]; then
  if [ "$WYMAGAJ" -eq 1 ]; then
    echo "   [BŁĄD] brak wytworów (APK, NSIS, ZIP) wersji $WER w: ${SZUKAJ[*]} — zbuduj je (tools/release/build-*.sh)"
    STATUS=1
  else
    echo "   [POMINIĘTO] brak wytworów (APK, NSIS, ZIP) wersji $WER w: ${SZUKAJ[*]} — budżety włączają się po zbudowaniu klientów"
  fi
fi
[ "$STATUS" -eq 0 ] && echo "budżety rozmiaru: OK" || echo "budżety rozmiaru: BŁĄD"
exit "$STATUS"
