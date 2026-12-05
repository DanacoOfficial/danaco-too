#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/secret-scan.sh
# Responsibility:   Implements secret-scan.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Kontrola sekretów w dodawanych wierszach (staged). Wypisuje tylko ścieżkę i numer wzorca — nigdy wartość.
#   tools/secret-scan.sh            sprawdza zmiany w indeksie (git diff --cached)
#   tools/secret-scan.sh --tree     sprawdza całe śledzone drzewo (git grep)
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2
PATTERNS="$(grep -vE '^[[:space:]]*(#|$)' tools/secret-patterns.txt | paste -sd'|')"

if [ "${1:-}" = "--tree" ]; then
  if git grep -qIE -e "$PATTERNS" -- . ':!tools/secret-patterns.txt'; then
    echo "KONTROLA SEKRETÓW: trafienia w pliki (wartości ukryte):" >&2
    git grep -lIE -e "$PATTERNS" -- . ':!tools/secret-patterns.txt' >&2
    exit 1
  fi
  echo "kontrola sekretów (drzewo): 0 trafień"
  exit 0
fi

STATUS=0
# Lista plików rozdzielona znakiem NUL i bez cytowania ścieżek (core.quotepath=off): nazwy z polskimi znakami i spacjami nie giną.
# Filtr dodanych wierszy odrzuca tylko nagłówek „+++ ”, a nie każdy wiersz zaczynający się od „++”.
while IFS= read -r -d '' file; do
  [ -n "$file" ] || continue
  if git -c core.quotepath=off diff --cached -U0 -- "$file" | grep -E '^\+' | grep -vE '^\+\+\+ ' | grep -qE -e "$PATTERNS"; then
    echo "KONTROLA SEKRETÓW: wzorzec klucza/tokenu w dodawanych wierszach pliku: $file" >&2
    STATUS=1
  fi
done < <(git -c core.quotepath=off diff --cached --name-only -z --diff-filter=ACMR -- . ':!tools/secret-patterns.txt')

if [ "$STATUS" -eq 0 ]; then
  echo "kontrola sekretów (indeks): 0 trafień"
fi
exit "$STATUS"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
