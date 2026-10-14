// Tokeny wyglądu: Theme.kt jest wytworem tools/generate-tokens.mjs i leży w ../../design-tokens.
// Skrypt budowy jest osobno, bo kompilator wziąłby go za źródło, gdyby leżał obok Theme.kt.
plugins {
    id("com.android.library")
}

android {
    namespace = "pl.danaco.too.designtokens"
    compileSdk = 36

    defaultConfig {
        minSdk = 34
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets {
        getByName("main") {
            kotlin.directories.add("../../design-tokens")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    api(platform("androidx.compose:compose-bom:2026.06.01"))
    api("androidx.compose.ui:ui-graphics")
    api("androidx.compose.ui:ui-unit")
}
