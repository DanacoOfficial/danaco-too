#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Test świeżości: wytwory generatorów w repozytorium muszą być identyczne z tym, co generatory
# wyemitują ze źródeł (contracts/schemas/contract.json, contracts/schemas/design-tokens.json).
# Nie modyfikuje drzewa roboczego — generuje do katalogu tymczasowego i porównuje.
set -eu
# Generatory i diff nie mogą zostawiać ani wymagać plików __pycache__/*.pyc (ustalenie „Świeżość zawodzi przy __pycache__”).
export PYTHONDONTWRITEBYTECODE=1

KORZEN="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$KORZEN"

BAZA_TMP="${TMPDIR:-/tmp}"
[ -d "$BAZA_TMP" ] || BAZA_TMP=/tmp
TMP="$(mktemp -d "$BAZA_TMP/danaco-too-swiezosc.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

node tools/contracts/generate.mjs --root "$TMP" > /dev/null
node tools/generate-tokens.mjs --root "$TMP" > /dev/null

STATUS=0
# Pliki budowy dopisane ręcznie obok wytworów nie pochodzą z generatora.
POMIJANE=(-x build.gradle.kts -x __pycache__ -x '*.pyc')
WYTWORY=(
  packages/typescript/contract
  packages/kotlin/contract
  packages/python/danaco_too_contract
  apps/windows/src-tauri/src/contract.rs
  packages/typescript/design-tokens/dist
  packages/kotlin/design-tokens
  apps/web/src/styles/too.css
  apps/windows/src/appearance/tokens.css
)
for sciezka in "${WYTWORY[@]}"; do
  if [ ! -e "$TMP/$sciezka" ]; then
    echo "BRAK wytworu generatora: $sciezka" >&2
    STATUS=1
    continue
  fi
  if ! diff -r "${POMIJANE[@]}" "$TMP/$sciezka" "$KORZEN/$sciezka" > /dev/null 2>&1; then
    echo "NIEŚWIEŻY wytwór: $sciezka (różni się od wyjścia generatora)" >&2
    diff -r "${POMIJANE[@]}" "$TMP/$sciezka" "$KORZEN/$sciezka" 2>&1 | head -n 8 >&2 || true
    STATUS=1
  fi
done

# Kopia tokenów rozszerzenia powstaje przez apps/extension/scripts/sync-tokens.mjs (dopisuje @font-face i nadpisania marki),
# więc porównujemy zmienne --too-* z wytworem dist/too.css (ustalenie „Kopie tokenów nieświeże i niesprawdzane”).
KOPIA_ROZSZERZENIA=apps/extension/src/appearance/tokens.css
if ! diff <(grep -E '^[[:space:]]+--too-[a-z0-9-]+:' "$TMP/packages/typescript/design-tokens/dist/too.css") \
          <(grep -E '^[[:space:]]+--too-[a-z0-9-]+:' "$KORZEN/$KOPIA_ROZSZERZENIA") > /dev/null 2>&1; then
  echo "NIEŚWIEŻA kopia tokenów: $KOPIA_ROZSZERZENIA (zmienne --too-* różnią się od dist/too.css; uruchom: node apps/extension/scripts/sync-tokens.mjs)" >&2
  STATUS=1
fi

if [ "$STATUS" -eq 0 ]; then
  echo "   świeżość: wszystkie wytwory zgodne ze źródłami"
fi
exit "$STATUS"
