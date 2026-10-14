#!/usr/bin/env bash
# Budżety rozmiaru paczek (PC3 §T3.1: P10–P12): APK arm64 ≤ 25 MB (uniwersalny ≤ 45 MB), NSIS ≤ 15 MB, ZIP rozszerzenia ≤ 500 KB.
#   tests/performance/budzety_rozmiaru.sh [katalog_wytworow]
# Szuka wytworów w katalogu (domyślnie korzeń repozytorium): *.apk, *-setup.exe / *.exe w bundle/nsis, dist/*.zip rozszerzenia.
# Brak wytworu = POMINIĘTO (kod 0) — budżety włączają się po scaleniu C2–C4; wytwór ponad budżet = kod 1.
set -u
KORZEN="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SZUKAJ="${1:-$KORZEN}"
STATUS=0
POMIJANE=(-not -path '*/node_modules/*' -not -path '*/.git/*' -not -path '*/.venv/*')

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
done < <(find "$SZUKAJ" -name '*.apk' "${POMIJANE[@]}" 2> /dev/null)

printf '== instalator NSIS\n'
while IFS= read -r plik; do
  [ -n "$plik" ] || continue
  znaleziono=1
  sprawdz "NSIS" "$plik" $((15 * 1024 * 1024))
done < <(find "$SZUKAJ" -path '*bundle/nsis/*.exe' "${POMIJANE[@]}" 2> /dev/null)

printf '== ZIP rozszerzenia\n'
while IFS= read -r plik; do
  [ -n "$plik" ] || continue
  znaleziono=1
  sprawdz "ZIP rozszerzenia" "$plik" $((500 * 1000))
done < <(find "$SZUKAJ" -path '*browser-extension*' -name '*.zip' "${POMIJANE[@]}" 2> /dev/null)

[ "$znaleziono" -eq 1 ] || echo "   [POMINIĘTO] brak wytworów (APK, NSIS, ZIP) w $SZUKAJ — budżety włączają się po scaleniu C2–C4"
[ "$STATUS" -eq 0 ] && echo "budżety rozmiaru: OK" || echo "budżety rozmiaru: BŁĄD"
exit "$STATUS"
