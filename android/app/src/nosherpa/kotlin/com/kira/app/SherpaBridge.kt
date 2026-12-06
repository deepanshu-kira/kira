package com.kira.app

/** Used by the build when the sherpa-onnx engine is NOT present: the own-voice feature stays off and KIRA keeps her other voices. */
object SherpaBridge {
    const val available = false
    @Volatile var lastError: String = ""
    fun load(model: String, tokens: String, lexicon: String, dataDir: String, voices: String = "", threads: Int = 2): Boolean = false
    fun generate(text: String, sid: Int, speed: Float): Pair<FloatArray, Int>? = null
    fun release() {}
}
