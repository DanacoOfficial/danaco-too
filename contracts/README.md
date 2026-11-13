# contracts

| Plik | Rola |
|---|---|
| `contract.json` | jedyne źródło kontraktu (koperta z `seq` i `correlationId`, zdarzenia z trasami HTTP w polu `route`, typy ładunków, błędy, enumy; wersja: pole `contractVersion` w `contracts/contract.json`) — decyzja „Kontrakt: jedno źródło” |
| `decisions-v1.schema.json` | schemat eksportu decyzji sesji administracyjnych (format v1) używany do kontroli czytnika decyzji w rdzeniu; źródło kontraktu: `hooks/work-mode/contracts/decisions.schema.json` w danaco-config |
| `design-tokens.json` | tokeny wyglądu (W3C DTCG). Źródło prawdy dla wyglądu klientów: zmiany tylko tutaj |
| `generate/` | generator typów (Node ESM, bez zależności): `wczytaj-kontrakt`, emitery TypeScript, Kotlin, Python, Rust |
| `fixtures/` | wspólne przykłady JSON |

Wytwory: `packages/typescript/contract`, `packages/kotlin/contract`, `packages/python/danaco_too_contract`, `apps/windows/src-tauri/src/contract.rs` oraz (z tokenów, `tools/generate-tokens.mjs`) `packages/typescript/design-tokens/dist/too.css` i `packages/kotlin/design-tokens/Theme.kt`. Procedura: [docs/runbooks/regeneracja-kontraktu.md](../docs/runbooks/regeneracja-kontraktu.md).
