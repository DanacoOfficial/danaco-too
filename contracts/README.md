# contracts

| Plik | Rola |
|---|---|
| `contract.json` | jedyne źródło kontraktu (koperta z `seq` i `correlationId`, zdarzenia z trasami HTTP w polu `route`, typy ładunków, błędy, enumy; wersja: pole `contractVersion` w `contracts/contract.json`) — decyzja „Kontrakt: jedno źródło” |
| `decisions-v1.schema.json` | schemat eksportu decyzji sesji administracyjnych — **kopia robocza** wg PA §A4.3 (źródło: `hooks/work-mode/contracts/` w danaco-config; po jego opublikowaniu zastąpić kopią bajt w bajt) |
| `design-tokens.json` | tokeny wyglądu (W3C DTCG). Pochodzenie: bajt w bajt kopia `too-tokeny.json` z makiet fazy projektowej (plan, PC2 §b); od fazy „szkielet repozytorium” to źródło prawdy, zmiany tylko tutaj |
| `generate/` | generator typów (Node ESM, bez zależności): `wczytaj-kontrakt`, emitery TypeScript, Kotlin, Python, Rust |
| `fixtures/` | wspólne przykłady JSON (od fazy „rdzeń”) |

Wytwory: `packages/typescript/contract`, `packages/kotlin/contract`, `packages/python/danaco_too_contract`, `apps/windows/src-tauri/src/contract.rs` oraz (z tokenów, `tools/generate-tokens.mjs`) `packages/typescript/design-tokens/dist/too.css` i `packages/kotlin/design-tokens/Theme.kt`. Procedura: [docs/runbooks/contract-regeneration.md](../docs/runbooks/contract-regeneration.md).
