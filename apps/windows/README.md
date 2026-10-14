# apps/windows — Danaco Too na Windows (Tauri 2)

Faza C3. Front: TypeScript + Vite bez frameworka (komponenty `too-*`, zmienne `--too-*` z `packages/typescript/design-tokens`).
Rust (`src-tauri/`): okno bez ramy, zasobnik, skróty globalne, pomocnik przy kursorze, przybornik krawędzi, autostart, klucz urządzenia, podpisy żądań.

| Element | Gdzie |
|---|---|
| okno główne (rozmowa, decyzje, ustawienia, parowanie) | `src/main.ts`, `index.html` |
| pomocnik przy kursorze (Ctrl+Spacja) | `src/pomocnik.ts`, `src-tauri/src/lib.rs` (`pokaz_pomocnika`) |
| przybornik krawędzi (menu zasobnika) | `src/przybornik.ts`, `przelacz_przybornik` |
| klient WS (wyzwanie → podpis → strumień, wznowienie `lastEventId`) | `src/lib/ws.ts` |
| podpisy ADR-12 (`DANACO-TOO-V1`, `…-WS-V1`) | `src-tauri/src/podpis.rs` |
| klucz Ed25519 zapieczętowany DPAPI | `src-tauri/src/klucz.rs` |
| atrapa rdzenia (kształt prawdziwego API, bez podpisów) | `dev/mock-core.mjs` |

Skróty: Ctrl+Spacja — pomocnik; Ctrl+Alt+Spacja — okno główne. Zamknięcie okna chowa je do zasobnika; `--ukryty` (autostart) startuje w zasobniku.

## Budowa i testy

```bash
pnpm install                      # w korzeniu monorepo (allowBuilds: esbuild)
pnpm --filter @danaco-too/windows run test      # vitest
pnpm --filter @danaco-too/windows run build     # tsc + vite → dist/
cargo test -p danaco-too-windows                # testy Rust (host Linux)
# instalator NSIS (krzyżowo, bez podpisu — podpis w C8):
cd apps/windows/src-tauri && RUSTFLAGS='-C target-feature=+crt-static' cargo xwin build --release --target x86_64-pc-windows-msvc
tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis
```
