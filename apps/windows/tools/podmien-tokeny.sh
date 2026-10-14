#!/usr/bin/env bash
# Podmienia tokeny wyglądu aplikacji Windows (src/wyglad/tokeny.css) na tokeny klienta webowego.
#   tools/podmien-tokeny.sh                    kopia z apps/web/src/styles/too.css z bieżącego drzewa
#   tools/podmien-tokeny.sh web-client-3       kopia z gałęzi (np. origin/web-client-3) bez przełączania drzewa
#   tools/podmien-tokeny.sh ścieżka/too.css    kopia z pliku
# Komponenty (zestaw.css) i układ (aplikacja.css) okno główne importuje wprost z apps/web, więc idą za klientem webowym same.
set -euo pipefail
tutaj="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cel="$tutaj/src/wyglad/tokeny.css"
zrodlo="${1:-}"
if [[ -z "$zrodlo" ]]; then
  tresc="$(cat "$tutaj/../web/src/styles/too.css")"
elif [[ -f "$zrodlo" ]]; then
  tresc="$(cat "$zrodlo")"
else
  tresc="$(git -C "$tutaj" show "$zrodlo:apps/web/src/styles/too.css")"
fi
grep -q -- '--too-tlo' <<<"$tresc" || { echo "To nie wygląda na plik tokenów --too-*: ${zrodlo:-apps/web}" >&2; exit 1; }
if [[ "$tresc" == "$(cat "$cel")" ]]; then echo "Tokeny bez zmian."; exit 0; fi
printf '%s\n' "$tresc" > "$cel"
echo "Podmieniono src/wyglad/tokeny.css ($(wc -l < "$cel") wierszy). Przebuduj: pnpm --filter @danaco-too/windows build"
