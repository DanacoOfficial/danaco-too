#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Podmienia tokeny wyglądu aplikacji Windows (src/appearance/tokens.css) na wytwór generatora tokenów
# (packages/typescript/design-tokens/dist/too.css — te same zmienne --too-* co w kliencie webowym).
# Zwykle wystarczy `node tools/generate-tokens.mjs` w korzeniu repozytorium: generator sam emituje tę kopię.
#   tools/sync-tokens.sh                    kopia z dist/too.css z bieżącego drzewa
#   tools/sync-tokens.sh web-client-3       kopia z gałęzi (np. origin/web-client-3) bez przełączania drzewa
#   tools/sync-tokens.sh ścieżka/too.css    kopia z pliku
# Komponenty (kit.css) i układ (application.css) okno główne importuje wprost z apps/web, więc idą za klientem webowym same.
set -euo pipefail
tutaj="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cel="$tutaj/src/appearance/tokens.css"
zrodlo="${1:-}"
if [[ -z "$zrodlo" ]]; then
  tresc="$(cat "$tutaj/../../packages/typescript/design-tokens/dist/too.css")"
elif [[ -f "$zrodlo" ]]; then
  tresc="$(cat "$zrodlo")"
else
  tresc="$(git -C "$tutaj" show "$zrodlo:packages/typescript/design-tokens/dist/too.css" 2> /dev/null || git -C "$tutaj" show "$zrodlo:apps/web/src/styles/too.css")"
fi
grep -q -- '--too-tlo' <<<"$tresc" || { echo "To nie wygląda na plik tokenów --too-*: ${zrodlo:-dist/too.css}" >&2; exit 1; }
if [[ "$tresc" == "$(cat "$cel")" ]]; then echo "Tokeny bez zmian."; exit 0; fi
printf '%s\n' "$tresc" > "$cel"
echo "Podmieniono src/appearance/tokens.css ($(wc -l < "$cel") wierszy). Przebuduj: pnpm --filter @danaco-too/windows build"
