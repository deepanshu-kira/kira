package com.kira.app

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import java.util.Locale

/** Android's own text-to-speech (no cloud). You pick the hi-IN voice you like; Google voices differ per phone. */
class Speaker private constructor(ctx: Context) {
    private val store = Store(ctx)
    private var ready = false
    private var tts: TextToSpeech? = null
    var onDone: (() -> Unit)? = null

    init {
        tts = TextToSpeech(ctx.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.language = Locale("hi", "IN")
                tts?.setPitch(1.05f)
                applySaved()
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(id: String?) {}
                    override fun onDone(id: String?) { this@Speaker.onDone?.invoke() }
                    @Deprecated("required override") override fun onError(id: String?) { this@Speaker.onDone?.invoke() }
                })
                ready = true
            }
        }
    }

    private fun hindiVoices(): List<Voice> =
        tts?.voices?.filter { it.locale.language == "hi" && !it.isNetworkConnectionRequired }?.sortedBy { it.name } ?: emptyList()

    private fun applySaved() {
        val v = hindiVoices()
        val chosen = v.firstOrNull { it.name == store.voice } ?: v.firstOrNull { it.name.contains("female", true) } ?: v.firstOrNull()
        if (chosen != null) tts?.voice = chosen
    }

    /** Next installed hi-IN voice. Returns its name so the UI can show it. */
    fun cycleVoice(): String {
        val v = hindiVoices()
        if (v.isEmpty()) return "koi hi-IN voice installed nahi"
        val next = v[(v.indexOfFirst { it.name == tts?.voice?.name } + 1) % v.size]
        tts?.voice = next
        store.voice = next.name
        return next.name
    }

    fun say(text: String) {
        if (!ready) { onDone?.invoke(); return }
        tts?.speak(text.take(1500), TextToSpeech.QUEUE_FLUSH, null, "kira")
    }

    fun stop() { tts?.stop() }

    companion object {
        @Volatile private var inst: Speaker? = null
        fun get(ctx: Context): Speaker = inst ?: synchronized(this) { inst ?: Speaker(ctx.applicationContext).also { inst = it } }
    }
}
