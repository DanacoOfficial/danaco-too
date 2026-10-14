#!/usr/bin/env bash
# Kontrola sekretów w dodawanych wierszach (staged). Wypisuje tylko ścieżkę i numer wzorca — nigdy wartość.
#   tools/secret-scan.sh            sprawdza zmiany w indeksie (git diff --cached)
#   tools/secret-scan.sh --tree     sprawdza całe śledzone drzewo (git grep)
set -u

KORZEN="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$KORZEN" || exit 2
WZORCE="$(grep -vE '^[[:space:]]*(#|$)' tools/secret-patterns.txt | paste -sd'|')"

if [ "${1:-}" = "--tree" ]; then
  if git grep -qIE -e "$WZORCE" -- . ':!tools/secret-patterns.txt'; then
    echo "KONTROLA SEKRETÓW: trafienia w pliki (wartości ukryte):" >&2
    git grep -lIE -e "$WZORCE" -- . ':!tools/secret-patterns.txt' >&2
    exit 1
  fi
  echo "kontrola sekretów (drzewo): 0 trafień"
  exit 0
fi

PLIKI="$(git diff --cached --name-only --diff-filter=ACMR -- . ':!tools/secret-patterns.txt')"
STATUS=0
while IFS= read -r plik; do
  [ -n "$plik" ] || continue
  if git diff --cached -U0 -- "$plik" | grep -E '^\+[^+]' | grep -qE -e "$WZORCE"; then
    echo "KONTROLA SEKRETÓW: wzorzec klucza/tokenu w dodawanych wierszach pliku: $plik" >&2
    STATUS=1
  fi
done <<< "$PLIKI"

if [ "$STATUS" -eq 0 ]; then
  echo "kontrola sekretów (indeks): 0 trafień"
fi
exit "$STATUS"
