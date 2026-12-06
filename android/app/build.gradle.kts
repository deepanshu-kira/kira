plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Wake word now trains on-device from Boss's own voice (Settings > Wake word sikhao, see docs/WAKEWORD.md). The Porcupine code below is the old optional route.
val wakeKeyword = file("src/main/assets/hey_kira.ppn")

// v5.8.2: KIRA's own offline voice. The sherpa-onnx engine is optional: with it (an AAR in app/libs, or the native libs in src/main/jniLibs plus Tts.kt) the real bridge is built,
// without it a stub is built and everything else works as before. See docs/OWN_VOICE.md.
val sherpaAar = file("libs/sherpa-onnx.aar")
val sherpaNative = file("src/main/jniLibs/arm64-v8a/libsherpa-onnx-jni.so").exists() && file("src/sherpa/kotlin/com/k2fsa/sherpa/onnx/Tts.kt").exists()
val sherpaOn = sherpaAar.exists() || sherpaNative

android {
    namespace = "com.kira.app"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.kira.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 29
        versionName = "5.12.0"
    }
    sourceSets {
        if (wakeKeyword.exists()) getByName("main").java.srcDir("src/wake/kotlin")
        getByName("main").java.srcDir(if (sherpaOn) "src/sherpa/kotlin" else "src/nosherpa/kotlin")
    }
    buildTypes {
        // v5.4.3: the debug build ran with Android's "debuggable" switch ON, which makes the whole app slower (the system cannot fully pre-compile and optimise it).
        // Off now. Same debug signing key, so the APK still installs over the old one. If Android Studio ever complains about this line, delete the whole buildTypes block.
        getByName("debug") { isDebuggable = false }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-messaging")
    implementation("com.squareup.okhttp3:okhttp:4.12.0") // WebSocket for Live voice
    if (sherpaAar.exists()) implementation(files("libs/sherpa-onnx.aar")) // v5.8.2: offline voice engine
    if (wakeKeyword.exists()) implementation("ai.picovoice:porcupine-android:3.0.2") // version from memory: check Maven Central
}

// Push needs your own google-services.json (Firebase console). Without it the app still works; it just polls instead of getting pushes.
if (file("google-services.json").exists()) apply(plugin = "com.google.gms.google-services")
