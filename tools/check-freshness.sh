#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tools/check-freshness.sh
# Responsibility:   Implements check-freshness.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
# Test świeżości: wytwory generatorów w repozytorium muszą być identyczne z tym, co generatory
# wyemitują ze źródeł (contracts/schemas/contract.json, contracts/schemas/design-tokens.json).
# Nie modyfikuje drzewa roboczego — generuje do katalogu tymczasowego i porównuje.
set -eu
# Generatory i diff nie mogą zostawiać ani wymagać plików __pycache__/*.pyc (ustalenie „Świeżość zawodzi przy __pycache__”).
export PYTHONDONTWRITEBYTECODE=1

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

BASE_TMP="${TMPDIR:-/tmp}"
[ -d "$BASE_TMP" ] || BASE_TMP=/tmp
TMP="$(mktemp -d "$BASE_TMP/danaco-too-freshness.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

node tools/contracts/generate.mjs --root "$TMP" > /dev/null
node tools/generate-tokens.mjs --root "$TMP" > /dev/null

STATUS=0
# Pliki budowy dopisane ręcznie obok wytworów oraz katalogi build/ (wynik gradle test w packages/kotlin) nie pochodzą z generatora.
SKIPPED=(-x build.gradle.kts -x build -x __pycache__ -x '*.pyc')
OUTPUTS=(
  packages/typescript/contract
  packages/kotlin/contract
  packages/python/danaco_too_contract
  apps/windows/src-tauri/src/contract.rs
  packages/typescript/design-tokens/dist
  packages/kotlin/design-tokens
  apps/web/src/styles/too.css
  apps/windows/src/appearance/tokens.css
)
for path in "${OUTPUTS[@]}"; do
  if [ ! -e "$TMP/$path" ]; then
    echo "BRAK wytworu generatora: $path" >&2
    STATUS=1
    continue
  fi
  if ! diff -r "${SKIPPED[@]}" "$TMP/$path" "$ROOT/$path" > /dev/null 2>&1; then
    echo "NIEŚWIEŻY wytwór: $path (różni się od wyjścia generatora)" >&2
    diff -r "${SKIPPED[@]}" "$TMP/$path" "$ROOT/$path" 2>&1 | head -n 8 >&2 || true
    STATUS=1
  fi
done

# Kopia tokenów rozszerzenia powstaje przez apps/extension/scripts/sync-tokens.mjs (dopisuje @font-face i nadpisania marki),
# więc porównujemy zmienne --too-* z wytworem dist/too.css (ustalenie „Kopie tokenów nieświeże i niesprawdzane”).
EXTENSION_COPY=apps/extension/src/appearance/tokens.css
if ! diff <(grep -E '^[[:space:]]+--too-[a-z0-9-]+:' "$TMP/packages/typescript/design-tokens/dist/too.css") \
          <(grep -E '^[[:space:]]+--too-[a-z0-9-]+:' "$ROOT/$EXTENSION_COPY") > /dev/null 2>&1; then
  echo "NIEŚWIEŻA kopia tokenów: $EXTENSION_COPY (zmienne --too-* różnią się od dist/too.css; uruchom: node apps/extension/scripts/sync-tokens.mjs)" >&2
  STATUS=1
fi

if [ "$STATUS" -eq 0 ]; then
  echo "   świeżość: wszystkie wytwory zgodne ze źródłami"
fi
exit "$STATUS"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
