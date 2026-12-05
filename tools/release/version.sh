#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Wersja wydań Danaco Too — jedno źródło: contracts/schemas/version.json ("wersja", "kodWersji").
#   tools/release/version.sh                 wypisuje wersję
#   tools/release/version.sh sprawdz         sprawdza zgodność z plikami składników (Tauri, Cargo, package.json); kod ≠ 0 przy rozbieżności
#   tools/release/version.sh ustaw X.Y.Z [kodWersji]   zapisuje wersję w version.json i we wszystkich składnikach
# Android czyta contracts/schemas/version.json bezpośrednio (apps/android/app/build.gradle.kts), więc nie wymaga zmian pliku.
set -euo pipefail
KORZEN="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
V="$KORZEN/contracts/schemas/version.json"
PLIKI_JSON=(apps/windows/package.json apps/extension/package.json apps/windows/src-tauri/tauri.conf.json)
CARGO="$KORZEN/Cargo.toml"

cargo_wersja() { sed -n '/^\[workspace.package\]/,/^\[/{s/^version *= *"\([^"]*\)".*/\1/p}' "$CARGO" | head -n1; }

case "${1:-}" in
  "")
    jq -er '.wersja' "$V"
    ;;
  sprawdz)
    W="$(jq -er '.wersja' "$V")"
    jq -e '.kodWersji | type == "number" and . >= 1' "$V" > /dev/null || { echo "kodWersji musi być liczbą ≥ 1" >&2; exit 1; }
    [[ "$W" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "wersja '$W' nie ma postaci X.Y.Z" >&2; exit 1; }
    status=0
    for p in "${PLIKI_JSON[@]}"; do
      [ "$(jq -r '.version' "$KORZEN/$p")" = "$W" ] || { echo "rozbieżność: $p ≠ $W" >&2; status=1; }
    done
    [ "$(cargo_wersja)" = "$W" ] || { echo "rozbieżność: Cargo.toml ≠ $W" >&2; status=1; }
    [ "$status" -eq 0 ] && echo "wersja $W zgodna we wszystkich składnikach"
    exit "$status"
    ;;
  ustaw)
    N="${2:?podaj wersję X.Y.Z}"
    [[ "$N" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "wersja musi mieć postać X.Y.Z" >&2; exit 2; }
    K="${3:-$(($(jq -er '.kodWersji' "$V") + 1))}"
    jq -n --arg w "$N" --argjson k "$K" '{wersja:$w, kodWersji:$k}' > "$V"
    for p in "${PLIKI_JSON[@]}"; do
      t="$(mktemp)"; jq --arg w "$N" '.version = $w' "$KORZEN/$p" > "$t" && cat "$t" > "$KORZEN/$p"; rm -f "$t"
    done
    sed -i '/^\[workspace.package\]/,/^\[/s/^version *= *"[^"]*"/version = "'"$N"'"/' "$CARGO"
    echo "ustawiono wersję $N (kodWersji $K); zaktualizuj Cargo.lock budową"
    ;;
  *)
    echo "Użycie: version.sh [sprawdz | ustaw X.Y.Z [kodWersji]]" >&2
    exit 2
    ;;
esac
