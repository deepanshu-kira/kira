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
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

// Built once. These patterns used to be compiled again for every spoken sentence (and for every installed voice), on the screen thread.
private val RX_URL = Regex("https?://\\S+")
private val RX_MARK = Regex("[*_`#>~|]+")
private val RX_EMOJI = Regex("\\p{So}|\\p{Cs}")
private val RX_SPACE = Regex("\\s+")
private val RX_FEMALE = Regex("female|hia|hic|ena|enc|-x-end|-x-ene", RegexOption.IGNORE_CASE)
private val RX_MALE = Regex("(?<![fe])male|hid|hie|-x-eng", RegexOption.IGNORE_CASE)

/** How long one sentence waits for the server voice before the phone's own voice says it instead. */
private const val SERVER_VOICE_WAIT_MS = 8_000
/** Saved server-voice sentences kept on the phone (about 250 KB each). The oldest are deleted first. */
private const val VOICE_CACHE_MAX = 150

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
        if (id != null && id.startsWith("f")) { fallbackLatch?.countDown(); return } // phone-voice fallback of one server-voice sentence
        if (id == null || !id.startsWith("s")) { done(); return }
        if (id.removePrefix("s").toIntOrNull() != gen) return
        val finished = synchronized(this) { pending--; if (pending <= 0) { pending = 0; !streamOpen } else false }
        if (finished) done()
    }

    /**
     * server = true: the natural server voice (/app/tts) speaks sentence by sentence. Each sentence is fetched the moment it is written
     * (while the one before is still playing), played in order, and any sentence the server cannot voice is spoken by the phone's own voice instead.
     */
    fun streamBegin(server: Boolean = false) {
        if (!store.voiceOn) return
        ++gen; stopAudio(); tts?.stop()
        synchronized(this) { pending = 0; streamOpen = true }
        ownStream = ownMode(); ownFirst = true
        srvStream = server || ownStream || store.needsRemote(); srvDown = false
        speaking = true
    }

    fun streamAdd(text: String) {
        val clean = speakable(text)
        if (!store.voiceOn || clean.isBlank()) return
        if (srvStream) {
            // v5.12: KIRA's own voice makes short pieces, one after the other, so the first words start early and no piece waits long for the model
            if (ownStream || store.voiceFor(hasHindi(clean)) == "own") { val first = ownFirst; ownFirst = false; OwnVoice.chunks(clean, first).forEach { serverAdd(it) } }
            else serverAdd(clean)
            return
        }
        if (!ready) return
        val g = gen
        synchronized(this) { pending++ }
        main.post {
            if (g != gen) return@post
            val hindi = hasHindi(clean)
            prepare(hindi)
            tts?.speak(SpokenText.clean(clean, hindi).take(500), TextToSpeech.QUEUE_ADD, null, "s$g")
        }
    }

    // ---- v5.7: server voice, sentence by sentence
    private class VoiceJob(val text: String, val own: Boolean = false, val dev: Boolean = false) {
        @Volatile var pcm: ByteArray? = null
        @Volatile var rate = 24000
        val ready = CountDownLatch(1)
    }
    private val player = Executors.newSingleThreadExecutor { r -> Thread(r, "kira-voice").apply { isDaemon = true } } // one thread: sentences play in the order they were written
    @Volatile private var srvStream = false
    @Volatile private var ownStream = false // v5.8.2: this answer is spoken by KIRA's own offline voice
    @Volatile private var ownFirst = true // v5.12: the first piece of an answer is cut short so the first words come out quickly
    private fun ownMode() = store.ownVoice && OwnVoice.ready(ctx)
    @Volatile private var srvDown = false // the server voice failed once in this answer: the rest of it goes straight to the phone voice
    @Volatile private var fallbackLatch: CountDownLatch? = null

    // ---- v5.8.1: saved copies of the server voice. A sentence KIRA has said once is kept on the phone, so it sounds the same later even with no internet, no token left or the daily limit reached.
    private fun cacheFile(text: String, tag: String = ""): java.io.File {
        val d = java.io.File(ctx.filesDir, "voicecache"); d.mkdirs()
        return java.io.File(d, VoicePhrases.key(store.persona + store.cacheTag(hasHindi(text)) + tag, text))
    }
    private fun cacheGet(text: String, tag: String = ""): Pair<ByteArray, Int>? = try {
        val f = cacheFile(text, tag)
        if (!f.exists()) null else {
            val b = f.readBytes()
            if (b.size <= 4) null else { f.setLastModified(System.currentTimeMillis()); Pair(b.copyOfRange(4, b.size), java.nio.ByteBuffer.wrap(b, 0, 4).int) }
        }
    } catch (e: Exception) { null }
    private fun cachePut(text: String, pcm: ByteArray, rate: Int, tag: String = "") {
        try {
            val f = cacheFile(text, tag)
            f.writeBytes(java.nio.ByteBuffer.allocate(4).putInt(rate).array() + pcm)
            val all = f.parentFile?.listFiles() ?: return
            if (all.size > VOICE_CACHE_MAX) all.sortedBy { it.lastModified() }.take(all.size - VOICE_CACHE_MAX).forEach { it.delete() }
        } catch (e: Exception) { /* a full disk must not stop the voice */ }
    }

    private fun serverAdd(clean: String) {
        val g = gen
        val hindi = hasHindi(clean)
        val pick = store.voiceFor(hindi) // v5.9: the voice Boss picked for this sentence's language
        val kind = Store.kindOf(pick)
        val own = if (kind == "own") true else if (kind == "") ownStream else false
        val dev = kind == "dev"
        val job = VoiceJob(clean.take(500), own, dev)
        synchronized(this) { pending++ }
        bg { // fetched now, so the next sentence is already here when the current one ends
            try {
                val ownTag = if (own) OwnVoice.cacheTag(ctx, job.text) else ""
                val hit = if (dev) null else cacheGet(job.text, ownTag) // v5.12: a sentence KIRA's own voice has said once is kept too (per voice and speed): the next time it is instant
                if (dev) {
                    // a phone voice: nothing to fetch, playJob speaks it on the device
                }
                else if (hit != null) { job.pcm = hit.first; job.rate = hit.second }
                else if (own) {
                    val o = OwnVoice.synth(ctx, job.text) // v5.8.2: made on the phone itself
                    if (o != null) { job.pcm = o.first; job.rate = o.second; if (g == gen && job.text.length <= 160) cachePut(job.text, o.first, o.second, ownTag) }
                }
                else if (!srvDown) {
                    val body = JSONObject().put("text", job.text)
                    if (kind == "srv") body.put("engine", pick.substringBefore(':')).put("voice", pick.substringAfter(':')).put("lang", if (hindi) "hi" else "en")
                    val r = Api.call(ctx, "POST", "/tts", body)
                    val p = r.json?.optString("pcm").orEmpty()
                    if (g == gen && r.ok && p.isNotEmpty()) {
                        job.pcm = Base64.decode(p, Base64.DEFAULT); job.rate = r.json?.optInt("rate", 24000) ?: 24000
                        cachePut(job.text, job.pcm!!, job.rate)
                    }
                    else if (g == gen) srvDown = true // no key, daily limit or no network
                }
            } catch (e: Exception) { srvDown = true }
            job.ready.countDown()
        }
        player.execute { playJob(job, g) }
    }

    private fun playJob(job: VoiceJob, g: Int) {
        try {
            var waited = 0
            val limit = if (job.own) 25_000 else SERVER_VOICE_WAIT_MS // the phone's own voice may need a moment (first sentence loads the model)
            while (g == gen && !job.ready.await(100, TimeUnit.MILLISECONDS) && waited < limit) waited += 100
            if (g != gen) return
            val data = job.pcm
            if (data != null) { if (job.own) playOwn(data, job.rate, g) else play(data, job.rate, g, finish = false) }
            else { if (!job.own && waited >= SERVER_VOICE_WAIT_MS) srvDown = true; if (!store.voiceLock || job.own || job.dev) speakOnDevice(job.text, g) } // too slow or refused: the phone's voice says this sentence (not with Voice lock: one voice only)
        } catch (e: Exception) { /* a failed sentence must not stop the next ones */ }
        finally { jobFinished(g) }
    }

    /** Speaks one sentence with the phone's own voice and waits (on the player thread) until it is finished, so the next sentence never overlaps it. */
    private fun speakOnDevice(text: String, g: Int) {
        drainOwn(g) // v5.12: what KIRA's own voice has queued is finished first, so the two voices never talk over each other
        if (!ready) return
        val latch = CountDownLatch(1)
        fallbackLatch = latch
        main.post {
            if (g != gen) { latch.countDown(); return@post }
            val hindi = hasHindi(text)
            prepare(hindi)
            if (tts?.speak(SpokenText.clean(text, hindi).take(500), TextToSpeech.QUEUE_ADD, null, "f$g") != TextToSpeech.SUCCESS) latch.countDown()
        }
        var waited = 0
        while (g == gen && !latch.await(100, TimeUnit.MILLISECONDS) && waited < 30_000) waited += 100
    }

    private fun jobFinished(g: Int) {
        if (g != gen) return
        val finished = synchronized(this) { pending--; if (pending <= 0) { pending = 0; !streamOpen } else false }
        if (finished) finishStream(g)
    }

    /** No more chunks will come. When the last one has been spoken, onDone fires. */
    fun streamEnd() {
        val finished = synchronized(this) { streamOpen = false; pending <= 0 }
        if (finished) finishStream(gen)
    }

    /** v5.12: KIRA's own voice queues its sentences on one open AudioTrack; onDone fires only after the last sound has really played (the mic must not hear her). */
    private fun finishStream(g: Int) {
        if (track == null) { done(); return }
        bg { drainOwn(g); if (g == gen) done() }
    }

    private val RX_SPLIT = Regex("(?<=[।.!?])\\s+|\\n+")
    /** Sentences for the own voice. Very short pieces are joined to the one before, so the voice does not stutter. */
    private fun sentences(t: String): List<String> {
        val out = ArrayList<String>()
        for (s in RX_SPLIT.split(t).map { it.trim() }.filter { it.isNotEmpty() }) {
            if (out.isNotEmpty() && out.last().length < 12) out[out.lastIndex] = out.last() + " " + s else out.add(s)
        }
        return out
    }

    /** No links, markdown signs or emoji read aloud. */
    private fun speakable(t: String) = t.replace(RX_URL, " link ").replace(RX_MARK, " ").replace(RX_EMOJI, " ").replace(RX_SPACE, " ").trim()
    private fun hasHindi(t: String) = t.any { it in 'ऀ'..'ॿ' }

    // ---- fallback: the phone's own voices (female first). Google's hi-IN female voices are the "hia" / "hic" ones.
    // v5.8.6: only voices that are really installed and work offline, best quality first. Some engines report "hin"/"eng" instead of "hi"/"en".
    private fun voicesFor(lang: String): List<Voice> {
        val long = if (lang == "hi") "hin" else "eng"
        return (try { tts?.voices } catch (e: Exception) { null })
            ?.filter { (it.locale.language == lang || it.locale.language == long) && !it.isNetworkConnectionRequired && it.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) != true }
            ?.sortedWith(compareByDescending<Voice> { it.quality }.thenBy { it.name }) ?: emptyList()
    }

    private fun isFemale(v: Voice) = RX_FEMALE.containsMatchIn(v.name) && !RX_MALE.containsMatchIn(v.name)

    /** The chosen voice per (language, persona, saved voice). Listing and sorting every installed voice is an engine call, so it is done once, not for every sentence. */
    private val picked = HashMap<String, Voice>()
    private fun pick(hindi: Boolean): Voice? {
        val key = (if (hindi) "h|" else "e|") + (store.persona == "jarvis") + "|" + store.voice + "|" + store.voiceFor(hindi)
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
    private fun prepare(hindi: Boolean) {
        val t = tts ?: return
        val v = pick(hindi)
        val pitch = store.ttsPitch * (if (store.persona == "jarvis") 0.8f else 1f)
        val rate = store.ttsRate
        if (appliedHindi != hindi) { t.language = if (hindi) Locale("hi", "IN") else Locale("en", "IN"); appliedHindi = hindi; appliedVoice = null }
        if (v != null && appliedVoice != v.name) { t.voice = v; appliedVoice = v.name }
        if (appliedPitch != pitch) { t.setPitch(pitch); appliedPitch = pitch }
        if (appliedRate != rate) { t.setSpeechRate(rate); appliedRate = rate }
    }

    private fun choose(hindi: Boolean): Voice? {
        val list = voicesFor(if (hindi) "hi" else "en").let { l -> if (hindi) l else l.filter { it.locale.country == "IN" }.ifEmpty { l } }
        val want = store.voiceFor(hindi)
        if (Store.kindOf(want) == "dev") list.firstOrNull { it.name == want.removePrefix("dev:") }?.let { return it } // v5.9: the voice Boss picked wins over everything else
        if (store.persona == "jarvis") return list.firstOrNull { !isFemale(it) } ?: list.firstOrNull() // Jarvis is a man: masculine voice on the phone fallback too
        list.firstOrNull { it.name == store.voice }?.let { return it }
        val best = list.filter { it.quality == list.first().quality } // female first, but never at the cost of a lower quality voice
        return best.firstOrNull { isFemale(it) } ?: best.firstOrNull()
    }

    /** Installed offline Hindi voices as (engine name, label), best first. */
    fun voiceOptions(): List<Pair<String, String>> = voicesFor("hi").mapIndexed { i, v ->
        val q = if (v.quality >= Voice.QUALITY_VERY_HIGH) "bahut high quality" else if (v.quality >= Voice.QUALITY_HIGH) "high quality" else "normal quality"
        v.name to "Awaaz ${i + 1}: $q (${v.name})"
    }

    /** v5.9: installed offline phone voices for one language as (id "dev:<name>", label), best first. */
    fun deviceChoices(hindi: Boolean): List<Pair<String, String>> = voicesFor(if (hindi) "hi" else "en").mapIndexed { i, v ->
        val q = if (v.quality >= Voice.QUALITY_VERY_HIGH) "bahut high quality" else if (v.quality >= Voice.QUALITY_HIGH) "high quality" else "normal quality"
        ("dev:" + v.name) to "Phone awaaz ${i + 1}: $q (${v.name})"
    }

    /**
     * v5.9: plays a short sample of ONE voice from the picker (any engine), so Boss can listen before choosing.
     * result(null) = it is playing; otherwise a short reason why it could not be played (shown to Boss).
     */
    fun previewPick(id: String, hindi: Boolean, voice: String? = null, result: (String?) -> Unit) {
        val g = ++gen
        stopAudio(); tts?.stop()
        synchronized(this) { pending = 0; streamOpen = false }
        speaking = true
        val sample = if (hindi) "\u0928\u092E\u0938\u094D\u0924\u0947 \u092C\u0949\u0938, \u092E\u0948\u0902 \u0915\u093F\u0930\u093E \u0939\u0942\u0901\u0964 \u0906\u092A\u0915\u0947 \u0916\u093E\u0924\u0947 \u092E\u0947\u0902 \u20B91,500 \u092C\u091A\u0947 \u0939\u0948\u0902\u0964" else "Hello Boss, I am Kira. You have 1,500 rupees left in your account."
        when (Store.kindOf(id)) {
            "dev" -> main.post {
                val t = tts
                val v = (try { t?.voices } catch (e: Exception) { null })?.firstOrNull { it.name == id.removePrefix("dev:") }
                if (t == null || !ready || v == null || g != gen) { done(); result("Ye phone ki awaaz mili nahi"); return@post }
                t.language = if (hindi) Locale("hi", "IN") else Locale("en", "IN")
                t.voice = v; t.setPitch(store.ttsPitch); t.setSpeechRate(store.ttsRate)
                forgetApplied() // the next normal sentence sets language and voice again
                t.speak(SpokenText.clean(sample, hindi), TextToSpeech.QUEUE_FLUSH, null, "kira")
                result(null)
            }
            "own" -> bg {
                val o = try { OwnVoice.synth(ctx, sample, voice?.let { KokoroVoices.byId(it) }) } catch (e: Exception) { null }
                if (g != gen) return@bg
                if (o == null) { done(); main.post { result("KIRA ki apni awaaz taiyaar nahi (engine/pack)" + (if (OwnVoice.err().isNotEmpty()) " | " + OwnVoice.err() else "") + if (!hindi) ", ya ye model sirf Hindi bolta hai" else "") }; return@bg }
                main.post { result(null) }
                try { play(o.first, o.second, g) } catch (e: Exception) { done() }
            }
            "srv" -> bg {
                val eng = id.substringBefore(':')
                val body = JSONObject().put("text", sample).put("engine", eng).put("voice", id.substringAfter(':')).put("lang", if (hindi) "hi" else "en")
                val r = if (store.token.isEmpty() || !Net.online(ctx)) null else Api.call(ctx, "POST", "/tts", body)
                val p = r?.json?.optString("pcm").orEmpty()
                if (g != gen) return@bg
                if (r != null && r.ok && p.isNotEmpty()) {
                    val raw = Base64.decode(p, Base64.DEFAULT); val rate = r.json?.optInt("rate", 24000) ?: 24000
                    main.post { result(null) }
                    try { play(raw, rate, g) } catch (e: Exception) { done() }
                } else {
                    done()
                    val why = if (store.token.isEmpty()) "Pehle phone connect karo" else if (!Net.online(ctx)) "Net nahi hai"
                        else if (eng == "chirp") "Chirp awaaz nahi bani: server par GOOGLE_TTS_KEY ya is mahine ki limit dekho"
                        else "Awaaz nahi bani: Gemini key ya aaj ki limit dekho"
                    main.post { result(why) }
                }
            }
            else -> { done(); main.post { result("Auto ka alag sample nahi hota") } }
        }
    }

    /** Speaks a sample with the phone's own voice and the current choice, speed and pitch (also when the server voice is in use). */
    fun preview() {
        val g = ++gen
        stopAudio(); tts?.stop()
        synchronized(this) { pending = 0; streamOpen = false }
        speaking = true
        main.post { deviceSay("\u0928\u092E\u0938\u094D\u0924\u0947 \u092C\u0949\u0938, \u092E\u0948\u0902 \u0915\u093F\u0930\u093E \u0939\u0942\u0901\u0964 \u0906\u092A\u0915\u0947 \u0916\u093E\u0924\u0947 \u092E\u0947\u0902 \u20B91,500 \u092C\u091A\u0947 \u0939\u0948\u0902\u0964", g) }
    }

    private fun deviceSay(text0: String, g: Int) {
        val text = speakable(text0)
        if (!ready || g != gen || text.isEmpty()) { done(); return }
        val hindi = hasHindi(text)
        prepare(hindi)
        tts?.speak(SpokenText.clean(text, hindi).take(1500), TextToSpeech.QUEUE_FLUSH, null, "kira")
    }

    // ---- main entry
    fun say(text: String, force: Boolean = false) {
        val g = ++gen
        stopAudio(); tts?.stop()
        synchronized(this) { pending = 0; streamOpen = false }
        if (text.isBlank() || (!store.voiceOn && !force)) { done(); return }
        speaking = true
        // v5.8.7: a prepared fixed reply plays in the server voice from the phone itself, whatever the Tez awaaz / Voice lock settings are
        val saved = if (store.phrasesAllowed()) VoicePhrases.get(ctx, store.phraseOwner(), text) else null
        if (saved != null) {
            bg { try { play(saved.first, saved.second, g) } catch (e: Exception) { if (g == gen) main.post { deviceSay(text, g) } } }
            return
        }
        // Fast voice: the phone's own voice speaks at once, no server round trip (this is the quickest way to answer)
        // v5.8.2: KIRA's own offline voice: the answer is cut into sentences and spoken one after the other
        if (store.voiceOn && (ownMode() || store.needsRemote())) {
            main.post { if (g == gen) { streamBegin(true); sentences(speakable(text)).forEach { streamAdd(it) }; streamEnd() } }
            return
        }
        if ((store.fastVoice && !store.voiceLock) || store.hasDevPick()) { main.post { deviceSay(text, g) }; return }
        bg {
            val key = text.take(700)
            val hit = cacheGet(key) // v5.8.1: a saved copy sounds exactly the same, with or without internet
            if (hit != null) { try { play(hit.first, hit.second, g); return@bg } catch (e: Exception) { if (g != gen) return@bg } }
            val canNet = store.token.isNotEmpty() && Net.online(ctx)
            val r = if (!canNet) null else Api.call(ctx, "POST", "/tts", JSONObject().put("text", key))
            val pcm = r?.json?.optString("pcm").orEmpty()
            if (g != gen) return@bg
            if (r != null && r.ok && pcm.isNotEmpty()) {
                try {
                    val raw = Base64.decode(pcm, Base64.DEFAULT); val rate = r.json?.optInt("rate", 24000) ?: 24000
                    cachePut(key, raw, rate)
                    play(raw, rate, g); return@bg
                } catch (e: Exception) { if (g != gen) return@bg }
            }
            if (store.voiceLock) { done(); return@bg } // one voice only: no switch to the phone's voice
            main.post { deviceSay(text, g) }
        }
    }

    /** Plays 16-bit mono PCM and blocks this (background) thread until it has finished or was cancelled. */
    // ---- v5.12: gapless playback for KIRA's own voice. One AudioTrack stays open for the whole answer; each sentence is just written behind the one before.
    @Volatile private var ownRate = 0
    @Volatile private var ownFrames = 0L

    private fun playOwn(data: ByteArray, rate: Int, g: Int) {
        val cur = track
        val t: AudioTrack
        if (cur != null && ownRate == rate && cur.state == AudioTrack.STATE_INITIALIZED && ownFrames > 0L) t = cur
        else {
            drainOwn(g)
            if (g != gen) return
            val min = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
            t = AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setAudioFormat(AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setBufferSizeInBytes(maxOf(min, rate)).setTransferMode(AudioTrack.MODE_STREAM).build() // about half a second of sound
            track = t; ownRate = rate; ownFrames = 0L
            t.play()
        }
        var off = 0
        while (off < data.size && g == gen) { val n = t.write(data, off, minOf(16384, data.size - off)); if (n <= 0) break; off += n }
        ownFrames += (data.size / 2).toLong()
    }

    /** Waits until everything written to KIRA's own-voice track has been played, then closes it. Does nothing when no track is open. */
    private fun drainOwn(g: Int) {
        val t = track ?: return
        var guard = 0
        while (g == gen && ownFrames > 0L && t.playbackHeadPosition.toLong() < ownFrames && guard++ < 1500) Thread.sleep(40)
        try { t.stop() } catch (e: Exception) {}
        try { t.release() } catch (e: Exception) {}
        if (track === t) track = null
        ownFrames = 0L
    }

    private fun play(data: ByteArray, rate: Int, g: Int, finish: Boolean = true) {
        drainOwn(g)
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
        if (g == gen && finish) done()
    }

    private fun stopAudio() { val t = track; track = null; ownFrames = 0L; try { t?.pause(); t?.flush(); t?.release() } catch (e: Exception) {} }

    /** Silences KIRA right now (does not call onDone, so continuous mode does not restart by itself). */
    fun stop() { gen++; speaking = false; synchronized(this) { pending = 0; streamOpen = false }; stopAudio(); tts?.stop() }

    companion object {
        @Volatile private var inst: Speaker? = null
        fun get(ctx: Context): Speaker = inst ?: synchronized(this) { inst ?: Speaker(ctx.applicationContext).also { inst = it } }
        /** v5.9.3: is KIRA talking right now? (Does not create the speaker.) The wake listener lets go of the mic meanwhile so she cannot hear herself. */
        fun speakingNow(): Boolean = inst?.speaking == true
    }
}
