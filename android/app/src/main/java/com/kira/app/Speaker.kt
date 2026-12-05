package com.kira.app

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Base64
import org.json.JSONObject
import java.util.Locale

/**
 * KIRA's voice. First choice: the natural female neural voice from the server (/app/tts, Gemini).
 * If that is not available (no key, daily cap, no network) it falls back to the phone's own TTS, picking a FEMALE Hindi / Indian-English voice.
 * Hindi should arrive in Devanagari ("spoken" field), which every Hindi voice pronounces correctly.
 */
class Speaker private constructor(private val ctx: Context) {
    private val store = Store(ctx)
    private val main = Handler(Looper.getMainLooper())
    private var ready = false
    private var tts: TextToSpeech? = null
    private var track: AudioTrack? = null
    @Volatile private var gen = 0 // bumps on every say()/stop(): a late server reply for an old request is dropped
    var onDone: (() -> Unit)? = null

    init {
        tts = TextToSpeech(ctx.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.setPitch(1.12f); tts?.setSpeechRate(0.95f)
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(id: String?) {}
                    override fun onDone(id: String?) { done() }
                    @Deprecated("required override") override fun onError(id: String?) { done() }
                })
                ready = true
            }
        }
    }

    private fun done() { main.post { onDone?.invoke() } }
    private fun hasHindi(t: String) = t.any { it in 'ऀ'..'ॿ' }

    // ---- fallback: the phone's own voices (female first). Google's hi-IN female voices are the "hia" / "hic" ones.
    private fun voicesFor(lang: String): List<Voice> =
        tts?.voices?.filter { it.locale.language == lang && !it.isNetworkConnectionRequired }?.sortedBy { it.name } ?: emptyList()

    private fun isFemale(v: Voice) = Regex("female|hia|hic|ena|enc|-x-end|-x-ene", RegexOption.IGNORE_CASE).containsMatchIn(v.name) && !Regex("(?<![fe])male|hid|hie|-x-eng", RegexOption.IGNORE_CASE).containsMatchIn(v.name)

    private fun pick(hindi: Boolean): Voice? {
        val list = voicesFor(if (hindi) "hi" else "en").let { l -> if (hindi) l else l.filter { it.locale.country == "IN" }.ifEmpty { l } }
        if (store.persona == "jarvis") return list.firstOrNull { !isFemale(it) } ?: list.firstOrNull() // Jarvis is a man: masculine voice on the phone fallback too
        return list.firstOrNull { it.name == store.voice } ?: list.firstOrNull { isFemale(it) } ?: list.firstOrNull()
    }

    /** Next installed Hindi voice. Returns its name so the UI can show it. */
    fun cycleVoice(): String {
        val v = voicesFor("hi")
        if (v.isEmpty()) return "koi hi-IN voice installed nahi"
        val next = v[(v.indexOfFirst { it.name == store.voice } + 1) % v.size]
        store.voice = next.name
        return next.name
    }

    private fun deviceSay(text: String, g: Int) {
        if (!ready || g != gen) { done(); return }
        val hindi = hasHindi(text)
        tts?.language = if (hindi) Locale("hi", "IN") else Locale("en", "IN")
        pick(hindi)?.let { tts?.voice = it }
        tts?.setPitch(if (store.persona == "jarvis") 0.8f else 1.12f)
        tts?.speak(text.take(1500), TextToSpeech.QUEUE_FLUSH, null, "kira")
    }

    // ---- main entry
    fun say(text: String) {
        val g = ++gen
        stopAudio(); tts?.stop()
        if (text.isBlank()) { done(); return }
        bg {
            val r = if (store.token.isEmpty() || !Net.online(ctx)) null else Api.call(ctx, "POST", "/tts", JSONObject().put("text", text.take(700)))
            val pcm = r?.json?.optString("pcm").orEmpty()
            if (g != gen) return@bg
            if (r != null && r.ok && pcm.isNotEmpty()) {
                try { play(Base64.decode(pcm, Base64.DEFAULT), r.json?.optInt("rate", 24000) ?: 24000, g); return@bg } catch (e: Exception) { if (g != gen) return@bg }
            }
            main.post { deviceSay(text, g) }
        }
    }

    /** Plays 16-bit mono PCM and blocks this (background) thread until it has finished or was cancelled. */
    private fun play(data: ByteArray, rate: Int, g: Int) {
        val min = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val t = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAudioFormat(AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setBufferSizeInBytes(maxOf(min, 8192)).setTransferMode(AudioTrack.MODE_STREAM).build()
        track = t
        t.play()
        var off = 0
        while (off < data.size && g == gen) { val n = t.write(data, off, minOf(8192, data.size - off)); if (n <= 0) break; off += n }
        val frames = data.size / 2
        var guard = 0
        while (g == gen && t.playbackHeadPosition < frames && guard++ < 600) Thread.sleep(50)
        try { t.stop() } catch (e: Exception) {}
        t.release(); if (track === t) track = null
        if (g == gen) done()
    }

    private fun stopAudio() { val t = track; track = null; try { t?.pause(); t?.flush(); t?.release() } catch (e: Exception) {} }

    fun stop() { gen++; stopAudio(); tts?.stop() }

    companion object {
        @Volatile private var inst: Speaker? = null
        fun get(ctx: Context): Speaker = inst ?: synchronized(this) { inst ?: Speaker(ctx.applicationContext).also { inst = it } }
    }
}
