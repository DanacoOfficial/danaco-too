# contracts

| Plik | Rola |
|---|---|
| `contract.json` | jedyne źródło kontraktu (koperta, zdarzenia, błędy, enumy; wersja 0.1.0) — ADR-5 |
| `design-tokens.json` | tokeny wyglądu (W3C DTCG). Pochodzenie: bajt w bajt kopia `too-tokeny.json` z makiet fazy projektowej (plan, PC2 §b); od C0 to źródło prawdy, zmiany tylko tutaj |
| `generate/` | generator typów (Node ESM, bez zależności): `wczytaj-kontrakt`, emitery TypeScript, Kotlin, Python, Rust |
| `fixtures/` | wspólne przykłady JSON (od fazy C1) |

Wytwory: `packages/typescript/contract`, `packages/kotlin/contract`, `packages/python/danaco_too_contract`, `apps/windows/src-tauri/src/contract.rs` oraz (z tokenów, `tools/generate-tokens.mjs`) `packages/typescript/design-tokens/dist/too.css` i `packages/kotlin/design-tokens/Theme.kt`. Procedura: [docs/runbooks/regeneracja-kontraktu.md](../docs/runbooks/regeneracja-kontraktu.md).
