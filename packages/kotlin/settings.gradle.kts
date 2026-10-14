// Kompozyt Gradle `packages/kotlin`: kontrakt, rdzeń klienta i tokeny wyglądu (C1 §C8).
// Włączany przez apps/android jako includeBuild("../../packages/kotlin").
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "danaco-too-kotlin"

include(":contract", ":client-core", ":design-tokens")

// Theme.kt (wytwór generatora) leży w design-tokens/ — katalog źródeł nie może zawierać skryptu budowy,
// bo kompilator wziąłby go za źródło. Skrypt modułu mieszka w modules/design-tokens.
project(":design-tokens").projectDir = file("modules/design-tokens")
