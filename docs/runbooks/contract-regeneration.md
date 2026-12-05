<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/runbooks/contract-regeneration.md -->
<!-- Responsibility:   Documents contract-regeneration.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Regeneracja kontraktu i tokenów

Wytwory generatorów nigdy nie są edytowane ręcznie (decyzja „Kontrakt: jedno źródło”). Podpisano: Danaco Official.

## Kontrakt

1. Zmień `contracts/schemas/contract.json` (jedyne źródło). Zmiana dodająca, następnie podnieś MINOR w `contractVersion`; łamiąca, następnie MAJOR z okresem przejściowym.
2. Uruchom generator (Node ≥ 26, bez zależności):

   ```bash
   node tools/contracts/generate.mjs
   ```

   Zapisuje: `packages/typescript/contract/`, `packages/kotlin/contract/`, `packages/python/danaco_too_contract/`, `apps/windows/src-tauri/src/contract.rs`.
3. Sprawdź: `git status` pokazuje tylko oczekiwane wytwory; `git diff --exit-code packages/ apps/windows/src-tauri/src/contract.rs` po ponownym uruchomieniu generatora daje kod 0.
4. Zacommituj `contract.json` razem z wytworami.

## Tokeny wyglądu

```bash
node tools/generate-tokens.mjs
```

Źródło: `contracts/schemas/design-tokens.json` (źródło tokenów wyglądu). Wytwory: `packages/typescript/design-tokens/dist/too.css` (zmienne `--too-*`, jasny `:root`, ciemny `[data-theme=dark]`) i `packages/kotlin/design-tokens/Theme.kt`.

## Test świeżości

`tools/check-freshness.sh` (wywoływany przez `tools/ladder.sh fast` i hook `pre-commit`) generuje wytwory do katalogu tymczasowego i porównuje je z repozytorium; nie zmienia drzewa roboczego. Kod ≠ 0 oznacza, że `contract.json` albo wytwór zmieniono bez generatora — uruchom polecenia powyżej i zacommituj wynik.

## Gdy generator zgłasza „Nadmiarowy plik”

W katalogu wytworów został plik, którego generator już nie emituje. Usuń go przez `rm` (kosz) i uruchom generator ponownie.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
