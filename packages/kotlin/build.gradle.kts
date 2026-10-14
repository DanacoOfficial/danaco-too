plugins {
    id("com.android.library") version "9.1.0" apply false
    id("org.jetbrains.kotlin.jvm") version "2.4.0" apply false
    id("org.jetbrains.kotlin.plugin.serialization") version "2.4.0" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.4.0" apply false
}

allprojects {
    group = "pl.danaco.too"
    version = "0.1.0"
}
