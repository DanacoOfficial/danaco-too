#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           apps/windows/tools/sync-tokens.sh
# Responsibility:   Implements sync-tokens.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Podmienia tokeny wyglądu aplikacji Windows (src/appearance/tokens.css) na wytwór generatora tokenów
# (packages/typescript/design-tokens/dist/too.css — te same zmienne --too-* co w kliencie webowym).
# Zwykle wystarczy `node tools/generate-tokens.mjs` w korzeniu repozytorium: generator sam emituje tę kopię.
#   tools/sync-tokens.sh                    kopia z dist/too.css z bieżącego drzewa
#   tools/sync-tokens.sh origin/main         kopia z gałęzi (np. origin/main) bez przełączania drzewa
#   tools/sync-tokens.sh ścieżka/too.css    kopia z pliku
# Komponenty (kit.css) i układ (application.css) okno główne importuje wprost z apps/web, więc idą za klientem webowym same.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
target="$here/src/appearance/tokens.css"
source="${1:-}"
if [[ -z "$source" ]]; then
  content="$(cat "$here/../../packages/typescript/design-tokens/dist/too.css")"
elif [[ -f "$source" ]]; then
  content="$(cat "$source")"
else
  content="$(git -C "$here" show "$source:packages/typescript/design-tokens/dist/too.css" 2> /dev/null || git -C "$here" show "$source:apps/web/src/styles/too.css")"
fi
grep -q -- '--too-background' <<<"$content" || { echo "To nie wygląda na plik tokenów --too-*: ${source:-dist/too.css}" >&2; exit 1; }
if [[ "$content" == "$(cat "$target")" ]]; then echo "Tokeny bez zmian."; exit 0; fi
printf '%s\n' "$content" > "$target"
echo "Podmieniono src/appearance/tokens.css ($(wc -l < "$target") wierszy). Przebuduj: pnpm --filter @danaco-too/windows build"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
