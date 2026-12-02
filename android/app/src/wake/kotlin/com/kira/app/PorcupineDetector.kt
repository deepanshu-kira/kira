package com.kira.app

import ai.picovoice.porcupine.PorcupineManager
import ai.picovoice.porcupine.PorcupineManagerCallback
import android.content.Context

/**
 * Real wake-word detector using Picovoice Porcupine. Compiled ONLY when android/app/src/main/assets/hey_kira.ppn exists (see
 * build.gradle.kts and docs/WAKEWORD.md). The AccessKey is typed into the app and never stored in the repo.
 * NOT TESTED on a device: the calls follow Picovoice's Android quick start (PorcupineManager.Builder, start, stop, delete).
 */
class PorcupineDetector(private val ctx: Context, private val accessKey: String) : WakeWordDetector {
    private var manager: PorcupineManager? = null

    override fun start(onWake: () -> Unit): Boolean = try {
        manager = PorcupineManager.Builder()
            .setAccessKey(accessKey)
            .setKeywordPath("hey_kira.ppn")
            .setSensitivity(0.7f)
            .build(ctx, PorcupineManagerCallback { onWake() })
        manager?.start()
        true
    } catch (e: Exception) {
        false
    }

    override fun stop() {
        try { manager?.stop(); manager?.delete() } catch (e: Exception) { /* already stopped */ }
        manager = null
    }
}
