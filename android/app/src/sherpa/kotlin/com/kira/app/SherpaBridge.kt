package com.kira.app

import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig

/** Used by the build when the sherpa-onnx engine is present (see android/app/build.gradle.kts and docs/OWN_VOICE.md). */
object SherpaBridge {
    const val available = true
    private var tts: OfflineTts? = null

    fun load(model: String, tokens: String, lexicon: String, dataDir: String): Boolean = try {
        release()
        val vits = OfflineTtsVitsModelConfig(model = model, lexicon = lexicon, tokens = tokens, dataDir = dataDir)
        val cfg = OfflineTtsConfig(model = OfflineTtsModelConfig(vits = vits, numThreads = 2, debug = false, provider = "cpu"))
        tts = OfflineTts(config = cfg)
        true
    } catch (e: Throwable) { android.util.Log.w("KIRA", "own voice load failed", e); tts = null; false }

    /** Samples (-1..1) and their sample rate. */
    fun generate(text: String, speed: Float): Pair<FloatArray, Int>? = try {
        val a = tts?.generate(text = text, sid = 0, speed = speed)
        if (a == null || a.samples.isEmpty()) null else Pair(a.samples, a.sampleRate)
    } catch (e: Throwable) { android.util.Log.w("KIRA", "own voice generate failed", e); null }

    fun release() { try { tts?.release() } catch (e: Throwable) {} ; tts = null }
}
