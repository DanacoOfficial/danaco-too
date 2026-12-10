#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/release/version.sh
# Responsibility:   Implements version.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
# Wersja wydań Danaco Too — jedno źródło: contracts/schemas/version.json ("version", "codeVersion").
#   tools/release/version.sh                 wypisuje wersję
#   tools/release/version.sh check           sprawdza zgodność z plikami składników (Tauri, Cargo, package.json, rdzeń i worker); kod ≠ 0 przy rozbieżności
#   tools/release/version.sh set X.Y.Z [codeVersion]   zapisuje wersję w version.json i we wszystkich składnikach
# Android czyta contracts/schemas/version.json bezpośrednio (apps/android/app/build.gradle.kts), więc nie wymaga zmian pliku.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
V="$ROOT/contracts/schemas/version.json"
JSON_FILES=(apps/windows/package.json apps/extension/package.json apps/web/package.json apps/windows/src-tauri/tauri.conf.json)
# Rdzeń i worker mają ten sam numer co klienci (jeden numer wydania produktu).
PY_PROJECTS=(services/core/pyproject.toml services/worker/pyproject.toml)
PY_MODULES=(services/core/src/danaco_too/__init__.py services/worker/src/danaco_too_worker/__init__.py)
CARGO="$ROOT/Cargo.toml"

cargo_version() { sed -n '/^\[workspace.package\]/,/^\[/{s/^version *= *"\([^"]*\)".*/\1/p}' "$CARGO" | head -n1; }
pyproject_version() { sed -n '/^\[project\]/,/^\[/{s/^version *= *"\([^"]*\)".*/\1/p}' "$1" | head -n1; }
module_version() { sed -n 's/^__version__ *= *"\([^"]*\)".*/\1/p' "$1" | head -n1; }

case "${1:-}" in
  "")
    jq -er '.version' "$V"
    ;;
  check)
    W="$(jq -er '.version' "$V")"
    jq -e '.codeVersion | type == "number" and . >= 1' "$V" > /dev/null || { echo "codeVersion musi być liczbą ≥ 1" >&2; exit 1; }
    [[ "$W" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "wersja '$W' nie ma postaci X.Y.Z" >&2; exit 1; }
    status=0
    for p in "${JSON_FILES[@]}"; do
      [ "$(jq -r '.version' "$ROOT/$p")" = "$W" ] || { echo "rozbieżność: $p ≠ $W" >&2; status=1; }
    done
    [ "$(cargo_version)" = "$W" ] || { echo "rozbieżność: Cargo.toml ≠ $W" >&2; status=1; }
    for p in "${PY_PROJECTS[@]}"; do
      [ "$(pyproject_version "$ROOT/$p")" = "$W" ] || { echo "rozbieżność: $p ≠ $W" >&2; status=1; }
    done
    for p in "${PY_MODULES[@]}"; do
      [ "$(module_version "$ROOT/$p")" = "$W" ] || { echo "rozbieżność: $p ≠ $W" >&2; status=1; }
    done
    [ "$status" -eq 0 ] && echo "wersja $W zgodna we wszystkich składnikach"
    exit "$status"
    ;;
  set)
    N="${2:?podaj wersję X.Y.Z}"
    [[ "$N" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "wersja musi mieć postać X.Y.Z" >&2; exit 2; }
    K="${3:-$(($(jq -er '.codeVersion' "$V") + 1))}"
    jq -n --arg w "$N" --argjson k "$K" '{version:$w, codeVersion:$k}' > "$V"
    for p in "${JSON_FILES[@]}"; do
      # Skrypt zmienia tylko wiersz pola "version" najwyższego poziomu (wcięcie 2 spacje), więc formatowanie pliku zostaje bez zmian.
      [ "$(jq -r '.version' "$ROOT/$p")" = "$N" ] && continue
      sed -i '0,/^  "version": *"[^"]*"/s//  "version": "'"$N"'"/' "$ROOT/$p"
      [ "$(jq -r '.version' "$ROOT/$p")" = "$N" ] || { echo "nie zmieniono wersji w $p (brak wiersza \"version\" z wcięciem 2 spacji)" >&2; exit 1; }
    done
    sed -i '/^\[workspace.package\]/,/^\[/s/^version *= *"[^"]*"/version = "'"$N"'"/' "$CARGO"
    for p in "${PY_PROJECTS[@]}"; do
      sed -i '/^\[project\]/,/^\[/s/^version *= *"[^"]*"/version = "'"$N"'"/' "$ROOT/$p"
    done
    for p in "${PY_MODULES[@]}"; do
      sed -i 's/^__version__ *= *"[^"]*"/__version__ = "'"$N"'"/' "$ROOT/$p"
    done
    echo "ustawiono wersję $N (codeVersion $K); zaktualizuj Cargo.lock budową"
    ;;
  *)
    echo "Użycie: version.sh [check | set X.Y.Z [codeVersion]]" >&2
    exit 2
    ;;
esac

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
