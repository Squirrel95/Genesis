plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val releaseStorePath = System.getenv("GENESIS_SIGNING_STORE_FILE")
val releaseStorePassword = System.getenv("GENESIS_SIGNING_STORE_PASSWORD")
val releaseKeyAlias = System.getenv("GENESIS_SIGNING_KEY_ALIAS")
val releaseKeyPassword = System.getenv("GENESIS_SIGNING_KEY_PASSWORD")
val releaseSigningReady = listOf(releaseStorePath, releaseStorePassword, releaseKeyAlias, releaseKeyPassword).all { !it.isNullOrBlank() }

android {
    namespace = "com.squirrelstudios.genesis"
    compileSdk = 35
    buildFeatures { compose = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    defaultConfig {
        applicationId = "com.squirrelstudios.genesis"
        minSdk = 26
        targetSdk = 35
        versionCode = 20
        versionName = "0.9.4-command-core"
    }
    signingConfigs {
        create("genesisRelease") {
            if (releaseSigningReady) {
                storeFile = file(releaseStorePath!!)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }
    buildTypes {
        getByName("release") {
            if (releaseSigningReady) signingConfig = signingConfigs.getByName("genesisRelease")
        }
    }
}
// A production APK must never silently fall back to an ephemeral debug key.
tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    doFirst {
        check(releaseSigningReady) { "Genesis release signing credentials are missing. Refusing unsigned or mismatched release." }
        check(file(releaseStorePath!!).isFile) { "Genesis permanent signing keystore is missing." }
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.foundation:foundation")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
