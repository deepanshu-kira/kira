package com.kira.app

import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig

/** Used by the build when the sherpa-onnx engine is present (see android/app/build.gradle.kts and docs/OWN_VOICE.md). */
object SherpaBridge {
    const val available = true
    private var tts: OfflineTts? = null
    @Volatile var lastError: String = ""

    /** [voices] not empty = a Kokoro pack (many voices in one file, picked by number); empty = an old single-voice VITS/Piper pack. */
    fun load(model: String, tokens: String, lexicon: String, dataDir: String, voices: String = "", threads: Int = 2): Boolean = try {
        release()
        val mc = if (voices.isNotEmpty()) {
            // lang "hi": words the English lexicon does not know (names, Hindi) go through espeak-ng's Hindi rules. English words in the lexicon stay English.
            val k = OfflineTtsKokoroModelConfig(model = model, voices = voices, tokens = tokens, dataDir = dataDir, lexicon = lexicon, lang = "hi")
            OfflineTtsModelConfig(kokoro = k, numThreads = threads, debug = false, provider = "cpu")
        } else {
            val v = OfflineTtsVitsModelConfig(model = model, lexicon = lexicon, tokens = tokens, dataDir = dataDir)
            OfflineTtsModelConfig(vits = v, numThreads = threads, debug = false, provider = "cpu")
        }
        tts = OfflineTts(config = OfflineTtsConfig(model = mc, maxNumSentences = 1))
        lastError = ""
        true
    } catch (e: Throwable) { android.util.Log.w("KIRA", "own voice load failed", e); tts = null; lastError = "load: " + e.javaClass.simpleName + ": " + (e.message ?: "").take(120); false }

    /** Samples (-1..1) and their sample rate. [sid] = which voice of the pack (0 for a single-voice pack). */
    fun generate(text: String, sid: Int, speed: Float): Pair<FloatArray, Int>? = try {
        val a = tts?.generate(text = text, sid = sid, speed = speed)
        if (a == null || a.samples.isEmpty()) { lastError = "generate: khaali awaaz"; null } else { lastError = ""; Pair(a.samples, a.sampleRate) }
    } catch (e: Throwable) { android.util.Log.w("KIRA", "own voice generate failed", e); lastError = "generate: " + e.javaClass.simpleName + ": " + (e.message ?: "").take(120); null }

    fun release() { try { tts?.release() } catch (e: Throwable) {} ; tts = null }
}
