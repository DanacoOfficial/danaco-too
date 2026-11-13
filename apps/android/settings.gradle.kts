// Danaco Too — klient Android (decyzja „Android: natywnie (Kotlin + Jetpack Compose)”). Kontrakt, rdzeń klienta i tokeny pochodzą z packages/kotlin (C1 §C8).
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

rootProject.name = "danaco-too-android"

include(":app")

includeBuild("../../packages/kotlin")
