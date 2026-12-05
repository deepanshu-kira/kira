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

// Built once. These patterns used to be compiled again for every spoken sentence (and for every installed voice), on the screen thread.
private val RX_URL = Regex("https?://\\S+")
private val RX_MARK = Regex("[*_`#>~|]+")
private val RX_EMOJI = Regex("\\p{So}|\\p{Cs}")
private val RX_SPACE = Regex("\\s+")
private val RX_FEMALE = Regex("female|hia|hic|ena|enc|-x-end|-x-ene", RegexOption.IGNORE_CASE)
private val RX_MALE = Regex("(?<![fe])male|hid|hie|-x-eng", RegexOption.IGNORE_CASE)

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
    /** True from say() until the voice has finished or was stopped. */
    @Volatile var speaking = false

    init {
        tts = TextToSpeech(ctx.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                val r0 = if (store.fastVoice) 1.08f else 0.95f
                tts?.setPitch(1.12f); tts?.setSpeechRate(r0); appliedPitch = 1.12f; appliedRate = r0
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(id: String?) {}
                    override fun onDone(id: String?) { utteranceDone(id) }
                    @Deprecated("required override") override fun onError(id: String?) { main.post { forgetApplied() }; utteranceDone(id) }
                })
                ready = true
            }
        }
    }

    private fun done() { speaking = false; main.post { onDone?.invoke() } }

    // ---- streaming speech: sentences are spoken while the answer is still being written (the first words come out after about a second)
    private var pending = 0
    private var streamOpen = false

    /** "s<gen>": a chunk of a streamed answer. A chunk from an older (stopped) stream is ignored. */
    private fun utteranceDone(id: String?) {
        if (id == null || !id.startsWith("s")) { done(); return }
        if (id.removePrefix("s").toIntOrNull() != gen) return
        val finished = synchronized(this) { pending--; if (pending <= 0) { pending = 0; !streamOpen } else false }
        if (finished) done()
    }

    fun streamBegin() {
        if (!store.voiceOn) return
        ++gen; stopAudio(); tts?.stop()
        synchronized(this) { pending = 0; streamOpen = true }
        speaking = true
    }

    fun streamAdd(text: String) {
        val clean = speakable(text)
        if (!store.voiceOn || clean.isBlank() || !ready) return
        val g = gen
        synchronized(this) { pending++ }
        main.post {
            if (g != gen) return@post
            prepare(hasHindi(clean), 1.08f)
            tts?.speak(clean.take(500), TextToSpeech.QUEUE_ADD, null, "s$g")
        }
    }

    /** No more chunks will come. When the last one has been spoken, onDone fires. */
    fun streamEnd() {
        val finished = synchronized(this) { streamOpen = false; pending <= 0 }
        if (finished) done()
    }

    /** No links, markdown signs or emoji read aloud. */
    private fun speakable(t: String) = t.replace(RX_URL, " link ").replace(RX_MARK, " ").replace(RX_EMOJI, " ").replace(RX_SPACE, " ").trim()
    private fun hasHindi(t: String) = t.any { it in 'ऀ'..'ॿ' }

    // ---- fallback: the phone's own voices (female first). Google's hi-IN female voices are the "hia" / "hic" ones.
    private fun voicesFor(lang: String): List<Voice> =
        (try { tts?.voices } catch (e: Exception) { null })?.filter { it.locale.language == lang && !it.isNetworkConnectionRequired }?.sortedBy { it.name } ?: emptyList()

    private fun isFemale(v: Voice) = RX_FEMALE.containsMatchIn(v.name) && !RX_MALE.containsMatchIn(v.name)

    /** The chosen voice per (language, persona, saved voice). Listing and sorting every installed voice is an engine call, so it is done once, not for every sentence. */
    private val picked = HashMap<String, Voice>()
    private fun pick(hindi: Boolean): Voice? {
        val key = (if (hindi) "h|" else "e|") + (store.persona == "jarvis") + "|" + store.voice
        picked[key]?.let { return it }
        val v = choose(hindi)
        if (v != null) picked[key] = v // a miss (voices not loaded yet) is not remembered: the next sentence tries again
        return v
    }

    // What the engine was last told. Every one of these settings is a call to the voice engine process, so they are sent only when they change.
    private var appliedHindi: Boolean? = null
    private var appliedVoice: String? = null
    private var appliedPitch = -1f
    private var appliedRate = -1f
    private fun forgetApplied() { appliedHindi = null; appliedVoice = null; appliedPitch = -1f; appliedRate = -1f }

    /** Language, voice, pitch and speed for the next sentence. Screen thread only (the callers post to it). */
    private fun prepare(hindi: Boolean, rate: Float) {
        val t = tts ?: return
        val v = pick(hindi)
        val pitch = if (store.persona == "jarvis") 0.8f else 1.12f
        if (appliedHindi != hindi) { t.language = if (hindi) Locale("hi", "IN") else Locale("en", "IN"); appliedHindi = hindi; appliedVoice = null }
        if (v != null && appliedVoice != v.name) { t.voice = v; appliedVoice = v.name }
        if (appliedPitch != pitch) { t.setPitch(pitch); appliedPitch = pitch }
        if (appliedRate != rate) { t.setSpeechRate(rate); appliedRate = rate }
    }

    private fun choose(hindi: Boolean): Voice? {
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

    private fun deviceSay(text0: String, g: Int) {
        val text = speakable(text0)
        if (!ready || g != gen || text.isEmpty()) { done(); return }
        prepare(hasHindi(text), if (store.fastVoice) 1.08f else 0.95f)
        tts?.speak(text.take(1500), TextToSpeech.QUEUE_FLUSH, null, "kira")
    }

    // ---- main entry
    fun say(text: String, force: Boolean = false) {
        val g = ++gen
        stopAudio(); tts?.stop()
        synchronized(this) { pending = 0; streamOpen = false }
        if (text.isBlank() || (!store.voiceOn && !force)) { done(); return }
        speaking = true
        // Fast voice: the phone's own voice speaks at once, no server round trip (this is the quickest way to answer)
        if (store.fastVoice || store.token.isEmpty() || !Net.online(ctx)) { main.post { deviceSay(text, g) }; return }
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

    /** Silences KIRA right now (does not call onDone, so continuous mode does not restart by itself). */
    fun stop() { gen++; speaking = false; synchronized(this) { pending = 0; streamOpen = false }; stopAudio(); tts?.stop() }

    companion object {
        @Volatile private var inst: Speaker? = null
        fun get(ctx: Context): Speaker = inst ?: synchronized(this) { inst ?: Speaker(ctx.applicationContext).also { inst = it } }
    }
}
