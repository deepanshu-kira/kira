package com.kira.app

/**
 * v5.9: the server voices Boss can pick (same names in Gemini TTS and in Google Cloud Chirp 3 HD).
 * Keep this list in step with VOICE_CATALOG in src/app/tts.ts: the server only accepts these names.
 */
object VoiceCatalog {
    class V(val name: String, val female: Boolean, val feel: String)

    val ALL: List<V> = listOf(
        V("Aoede", true, "halki, khuli"), V("Kore", true, "pakki, saaf"), V("Leda", true, "jawaan"), V("Zephyr", true, "chamakdaar"),
        V("Sulafat", true, "garam, apnapan"), V("Vindemiatrix", true, "narm"), V("Achernar", true, "komal"), V("Callirrhoe", true, "aaraam wali"),
        V("Autonoe", true, "tez, roshan"), V("Despina", true, "smooth"), V("Erinome", true, "saaf"), V("Laomedeia", true, "khush"),
        V("Gacrux", true, "paripakv"), V("Pulcherrima", true, "seedhi"),
        V("Charon", false, "jaankaar"), V("Puck", false, "khush"), V("Fenrir", false, "josheela"), V("Orus", false, "pakki"),
        V("Algieba", false, "smooth"), V("Umbriel", false, "aaraam wali"), V("Iapetus", false, "saaf"), V("Enceladus", false, "saans wali"),
        V("Alnilam", false, "pakki"), V("Schedar", false, "barabar"), V("Achird", false, "dostana"), V("Algenib", false, "bhaari"),
        V("Rasalgethi", false, "jaankaar"), V("Sadachbia", false, "zindadil"), V("Sadaltager", false, "samajhdaar"), V("Zubenelgenubi", false, "casual"),
    )

    /** (id, label) for one engine ("gemini" or "chirp"): women's voices first. */
    fun choices(engine: String): List<Pair<String, String>> = ALL.map { v ->
        (engine + ":" + v.name) to v.name + (if (v.female) "  (aurat)" else "  (mard)") + ": " + v.feel
    }
}
