<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/adr/0005-contract-single-source.md -->
<!-- Responsibility:   Documents 0005-contract-single-source.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# ADR-5 — Kontrakt: jedno źródło

Status: obowiązująca. Podpisano: Danaco Official.

## Kontekst

Pięć światów (Kotlin, Rust, TypeScript ×2, Python) bez wspólnego kompilatora. Wzór: `contract.json` Console z generatorem i skill `contract-source-truth`.

## Decyzja

`contracts/schemas/contract.json` jest jedynym źródłem komend (`area.action`), zdarzeń, kodów błędów, enumów i typów. Generator Node ESM (`tools/contracts/generate.mjs`, bez zależności) emituje typy do `packages/typescript/contract`, `packages/kotlin/contract` (kotlinx.serialization), `packages/python/danaco_too_contract` i `apps/windows/src-tauri/src/contract.rs`. Wersjonowanie: `contractVersion` SemVer + `contractHash` przy powitaniu; zmiana dodająca = MINOR, łamiąca = MAJOR z okresem przejściowym (dodaj nowe, następnie oznacz stare jako wycofywane, następnie usuń po dwóch wydaniach); rdzeń obsługuje klientów o jedną wersję MAJOR wstecz.

## Skutki

- Test świeżości (`tools/check-freshness.sh`) w `tools/ladder.sh fast` i w hooku `pre-commit`: ręczna zmiana wytworu albo `contract.json` bez generatora zatrzymuje commit.
- Test zgodności koperty z kontraktem w `tests/integration/contract`.
- Emiter Pythona generuje klasy `dataclass` ze stdlib (bez `pydantic`), by pakiet działał bez zależności; warstwa `pydantic` może zostać dodana bez zmiany kontraktu.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
