<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# packages/kotlin

Kompozyt Gradle (`includeBuild` z `apps/android`). Wersje: AGP 9.1.0, Kotlin 2.4.0, Gradle 9.8.0.

| Moduł | Zawartość | Uwagi |
|---|---|---|
| `contract` | `Contract.kt` (wytwór generatora) | JVM; nie edytować ręcznie |
| `client-core` | koperta, WebSocket (OkHttp), ponowienie, wznowienie, kolejka offline | JVM, testy JUnit; bez zależności od Androida |
| `design-tokens` | `Theme.kt` (wytwór `tools/generate-tokens.mjs`) | biblioteka Androida; skrypt budowy w `modules/design-tokens` (kompilator wziąłby `build.gradle.kts` obok `Theme.kt` za źródło) |

Testy modułu: `gradle --no-daemon -p packages/kotlin :client-core:test` (nexus).
