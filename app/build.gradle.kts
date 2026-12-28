import java.util.Properties

plugins { id("com.android.application") }

// Anything personal stays in local.properties, which git ignores.
val local = Properties().apply {
    rootProject.file("local.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}

android {
    buildFeatures { buildConfig = true }
    namespace = "com.pragmaticaudio.realtv"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.pragmaticaudio.realtv"
        minSdk = 30
        targetSdk = 34
        versionCode = 1
        versionName = "0.1"
        buildConfigField("String", "FAVOURITES", "\"${local.getProperty("realtv.favourites", "")}\"")
    }
    buildTypes { release { signingConfig = signingConfigs.getByName("debug") } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
}
