package com.kira.app

/**
 * v5.12: the voices of KIRA's own offline model (Kokoro-82M, "kokoro-int8-multi-lang-v1_0").
 * The number (sid) is the voice's place in voices.bin. 31-34 are the four Hindi voices; the English ones come with the same model.
 * Pure logic (no Android classes), so it is easy to test.
 */
object KokoroVoices {
    class V(val id: String, val sid: Int, val hindi: Boolean, val female: Boolean, val label: String)

    val HI: List<V> = listOf(
        V("hf_alpha", 31, true, true, "Alpha: Hindi, aurat (KIRA ki default)"),
        V("hf_beta", 32, true, true, "Beta: Hindi, aurat"),
        V("hm_omega", 33, true, false, "Omega: Hindi, mard"),
        V("hm_psi", 34, true, false, "Psi: Hindi, mard"),
    )
    val EN: List<V> = listOf(
        V("af_heart", 3, false, true, "Heart: English, aurat (US)"),
        V("af_bella", 2, false, true, "Bella: English, aurat (US)"),
        V("af_nicole", 6, false, true, "Nicole: English, aurat (US)"),
        V("af_sarah", 9, false, true, "Sarah: English, aurat (US)"),
        V("af_sky", 10, false, true, "Sky: English, aurat (US)"),
        V("af_nova", 7, false, true, "Nova: English, aurat (US)"),
        V("af_aoede", 1, false, true, "Aoede: English, aurat (US)"),
        V("bf_emma", 21, false, true, "Emma: English, aurat (UK)"),
        V("bf_isabella", 22, false, true, "Isabella: English, aurat (UK)"),
        V("am_michael", 16, false, false, "Michael: English, mard (US)"),
        V("am_fenrir", 14, false, false, "Fenrir: English, mard (US)"),
        V("am_puck", 18, false, false, "Puck: English, mard (US)"),
        V("bm_george", 26, false, false, "George: English, mard (UK)"),
        V("bm_fable", 25, false, false, "Fable: English, mard (UK)"),
    )
    val ALL: List<V> = HI + EN

    fun byId(id: String): V? = ALL.firstOrNull { it.id == id }

    /** KIRA's own pairing per AI persona: ("" = KIRA, friday, jarvis, edith). The voice Boss picks himself always wins over this. */
    fun defaultId(persona: String, hindi: Boolean): String = when (persona) {
        "friday" -> if (hindi) "hf_beta" else "bf_emma"
        "jarvis" -> if (hindi) "hm_omega" else "bm_george"
        "edith" -> if (hindi) "hf_beta" else "af_bella"
        else -> if (hindi) "hf_alpha" else "af_heart"
    }

    /** Base speaking speed per persona (1.0 = normal). */
    fun baseSpeed(persona: String): Float = when (persona) {
        "jarvis" -> 0.97f
        "edith" -> 1.04f
        else -> 1.0f
    }

    /** The voice to use for a sentence: Boss's pick (id) if it exists, else the persona's default. */
    fun resolve(picked: String, persona: String, hindi: Boolean): V =
        byId(picked) ?: byId(defaultId(persona, hindi)) ?: HI[0]

    /** The list for a picker: the language's own voices first, then the others. */
    fun listFor(hindi: Boolean): List<V> = if (hindi) HI + EN else EN + HI
}
