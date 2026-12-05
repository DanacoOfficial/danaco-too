plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// Jedno źródło wersji wydań: contracts/schemas/version.json ("version" → versionName, "codeVersion" → versionCode); zob. tools/release/version.sh.
val releaseVersion: String = providers.fileContents(rootProject.layout.projectDirectory.file("../../contracts/schemas/version.json"))
    .asText.get()
val tooVersionName: String = Regex("\"wersja\"\\s*:\\s*\"([^\"]+)\"").find(releaseVersion)!!.groupValues[1]
val tooVersionCode: Int = Regex("\"kodWersji\"\\s*:\\s*(\\d+)").find(releaseVersion)!!.groupValues[1].toInt()

android {
    namespace = "pl.danaco.too"
    compileSdk = 36

    defaultConfig {
        applicationId = "pl.danaco.too"
        minSdk = 34
        targetSdk = 36
        versionCode = tooVersionCode
        versionName = tooVersionName
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    // Wydanie: R8 zmniejsza APK (budżet rozmiaru APK: ≤ 25 MB); podpis robi tools/release/build-android.sh (apksigner), nie Gradle.
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    // Moduły wspólne z packages/kotlin (kompozyt includeBuild).
    implementation("pl.danaco.too:contract")
    implementation("pl.danaco.too:client-core")
    implementation("pl.danaco.too:design-tokens")

    implementation(platform("androidx.compose:compose-bom:2026.06.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.4")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.9.0")

    // Klient rdzenia: HTTP i WebSocket (OkHttp), podpisy Ed25519 (BouncyCastle; rdzeń przyjmuje wyłącznie Ed25519).
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.bouncycastle:bcprov-jdk18on:1.81")

    implementation("androidx.biometric:biometric:1.1.0")
    implementation("androidx.fragment:fragment:1.8.9")

    debugImplementation("androidx.compose.ui:ui-tooling")

    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test:rules:1.7.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
    androidTestImplementation("org.jetbrains.kotlin:kotlin-test-junit:2.4.0")
    testImplementation("org.jetbrains.kotlin:kotlin-test-junit:2.4.0")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
}

// Teksty interfejsu z jednego źródła: contracts/schemas/text-pl.json trafia do zasobów APK (assets/text-pl.json),
// a aplikacja czyta z niego blok `teksty.android` (pl.danaco.too.tekst.Teksty).
abstract class CopyPolishTexts : DefaultTask() {
    @get:InputFile
    abstract val source: RegularFileProperty

    @get:OutputDirectory
    abstract val directory: DirectoryProperty

    @TaskAction
    fun copy() {
        val target = directory.get().asFile
        target.mkdirs()
        source.get().asFile.copyTo(target.resolve("text-pl.json"), overwrite = true)
    }
}

val copyPolishTexts = tasks.register<CopyPolishTexts>("copyPolishTexts") {
    source.set(rootProject.layout.projectDirectory.file("../../contracts/schemas/text-pl.json"))
    directory.set(layout.buildDirectory.dir("generated/teksty"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(copyPolishTexts, CopyPolishTexts::directory)
    }
}

// Jedno polecenie `gradle testDebugUnitTest` uruchamia też testy client-core z packages/kotlin.
// Nazwa dołączonej kompozycji to nazwa katalogu ("kotlin").
tasks.matching { it.name == "testDebugUnitTest" }.configureEach {
    dependsOn(gradle.includedBuild("kotlin").task(":client-core:test"))
}
