# Kontrakt: jedno źródło

Status: przyjęta; wdrożona w fazie „szkielet repozytorium” (wersja kontraktu 0.1.0). Data: 2026-10-14. Podpisano: Danaco Official.

## Kontekst

Pięć światów (Kotlin, Rust, TypeScript ×2, Python) bez wspólnego kompilatora. Wzór: `contract.json` Console z generatorem i skill `kontrakt-zrodlo-prawdy`.

## Decyzja

`contracts/contract.json` jest jedynym źródłem komend (`obszar.czynnosc`), zdarzeń, kodów błędów, enumów i typów. Generator Node ESM (`contracts/generate/generate.mjs`, bez zależności) emituje typy do `packages/typescript/contract`, `packages/kotlin/contract` (kotlinx.serialization), `packages/python/danaco_too_contract` i `apps/windows/src-tauri/src/contract.rs`. Wersjonowanie: `contractVersion` SemVer + `contractHash` przy powitaniu; zmiana dodająca = MINOR, łamiąca = MAJOR z okresem przejściowym (dodaj nowe → oznacz stare jako wycofywane → usuń po dwóch wydaniach); rdzeń obsługuje klientów o jedną wersję MAJOR wstecz.

## Skutki

- Test świeżości (`tools/check-freshness.sh`) w `tools/ladder.sh fast` i w hooku `pre-commit`: ręczna zmiana wytworu albo `contract.json` bez generatora zatrzymuje commit.
- Test zgodności koperty z kontraktem w `tests/contract`.
- Odstępstwo wykonawcze fazy „szkielet repozytorium”: emiter Pythona generuje klasy `dataclass` ze stdlib (bez `pydantic`), by pakiet działał bez zależności; warstwa `pydantic` może zostać dodana w fazie „rdzeń” bez zmiany kontraktu.
