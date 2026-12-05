package com.kira.app

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.ToneGenerator
import java.io.File
import kotlin.math.max

object WakeFiles {
    fun model(ctx: Context) = File(ctx.filesDir, "wake_model.txt")
    fun trained(ctx: Context) = WakeModel.load(model(ctx)) != null
}

/** Listens with the microphone and fires when a speech segment matches one of Boss's own recorded wake phrases. All on the phone. */
class TemplateDetector(private val ctx: Context) : WakeWordDetector {
    @Volatile private var running = false
    @Volatile private var pausedUntil = 0L
    private var thread: Thread? = null

    override fun pause(ms: Long) { pausedUntil = System.currentTimeMillis() + ms }

    override fun start(onWake: () -> Unit): Boolean {
        val model = WakeModel.load(WakeFiles.model(ctx)) ?: return false
        if (ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return false
        val min = AudioRecord.getMinBufferSize(WakeDsp.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (min <= 0) return false
        val rec = try {
            AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, WakeDsp.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, max(min, 16000))
        } catch (e: Exception) { return false }
        if (rec.state != AudioRecord.STATE_INITIALIZED) { rec.release(); return false }
        running = true
        var lastWake = 0L
        val seg = VoiceSegmenter(220) { s ->
            val now = System.currentTimeMillis()
            if (now - lastWake > 3000 && model.matches(s, Store(ctx).wakeSens)) { lastWake = now; onWake() }
        }
        thread = Thread {
            val buf = ShortArray(1600)
            var recording = false
            while (running) {
                if (System.currentTimeMillis() < pausedUntil) { // the app is using the mic (speech recogniser): let go of it
                    if (recording) { try { rec.stop() } catch (_: Exception) { }; recording = false }
                    try { Thread.sleep(200) } catch (_: InterruptedException) { }
                    continue
                }
                if (!recording) { try { rec.startRecording(); recording = true; seg.reset() } catch (_: Exception) { try { Thread.sleep(500) } catch (_: InterruptedException) { }; continue } }
                val n = rec.read(buf, 0, buf.size)
                if (n > 0) seg.feed(buf, n) else if (n < 0) { try { Thread.sleep(200) } catch (_: InterruptedException) { } }
            }
            try { rec.stop() } catch (_: Exception) { }
            rec.release()
        }.also { it.isDaemon = true; it.start() }
        return true
    }

    override fun stop() { running = false; thread = null }
}

/**
 * Guided recording of Boss's wake phrases (and some normal speech, so the threshold can be set sensibly). Runs on a background thread.
 * v5.8: shorter (3 phrases x 4 takes + 4 short sentences, about a minute), forgiving (a take that fails 4 times is skipped, not fatal; 3 good takes per
 * phrase are enough; what was recorded is kept for "Dobara try"), room noise is measured BEFORE the beep, the beep's echo is skipped, longer windows
 * (3.5 s for a phrase, 5 s for a sentence), and it waits until the wake listener has really let go of the microphone.
 */
object WakeTrainer {
    val PHRASES = listOf("Hey Kira", "Kira", "Suno Kira")
    private val OTHER = listOf("Chai chahiye", "Kitne baje hain", "Aaj mausam accha hai", "Phone charge par lagao")
    const val TAKES = 4
    private const val MIN_OK = 3
    private const val TRIES = 4
    @Volatile var cancel = false

    // Kept between attempts so "Dobara try" continues instead of starting from zero. Cleared after a successful training.
    private val kept = LinkedHashMap<String, MutableList<ShortArray>>()
    private val keptNeg = ArrayList<ShortArray>()

    private fun levelOf(buf: ShortArray, n: Int): Int {
        var peak = 0
        for (i in 0 until n) { val a = kotlin.math.abs(buf[i].toInt()); if (a > peak) peak = a }
        return (peak * 100 / 12000).coerceIn(0, 100)
    }

    /**
     * One recording session: room noise (0.4 s) -> beep -> 0.3 s skipped (the beep's echo) -> `ms` of Boss's voice.
     * Returns (quiet, clip) or null when the microphone could not be opened.
     */
    private fun record(ms: Int, onLevel: (Int) -> Unit): Pair<ShortArray, ShortArray>? {
        val min = AudioRecord.getMinBufferSize(WakeDsp.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val rec = try { AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, WakeDsp.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, max(min, 32000)) } catch (e: Exception) { return null }
        if (rec.state != AudioRecord.STATE_INITIALIZED) { rec.release(); return null }
        val quiet = ShortArray(WakeDsp.RATE * 400 / 1000)
        val skip = ShortArray(WakeDsp.RATE * 300 / 1000)
        val clip = ShortArray(WakeDsp.RATE * ms / 1000)
        fun fill(dst: ShortArray, report: Boolean): Boolean {
            var off = 0
            while (off < dst.size && !cancel) {
                val n = rec.read(dst, off, minOf(1600, dst.size - off)); if (n <= 0) return false
                if (report) onLevel(levelOf(dst.copyOfRange(off, off + n), n)); off += n
            }
            return !cancel
        }
        try {
            rec.startRecording()
            if (rec.recordingState != AudioRecord.RECORDSTATE_RECORDING) return null
            if (!fill(quiet, false)) return null
            beep()
            if (!fill(skip, false)) return null
            if (!fill(clip, true)) return null
        } catch (e: Exception) { return null }
        finally { try { rec.stop() } catch (_: Exception) { }; rec.release() }
        return quiet to clip
    }

    private fun beep() { try { ToneGenerator(android.media.AudioManager.STREAM_MUSIC, 70).startTone(ToneGenerator.TONE_PROP_BEEP, 120) } catch (_: Exception) { } }

    /** onPrompt(text, step, total); onDone(summary or null on cancel); onLevel(0..100) = live microphone level. */
    fun run(ctx: Context, onPrompt: (String, Int, Int) -> Unit, onDone: (String?) -> Unit, onLevel: (Int) -> Unit = {}) {
        cancel = false
        Thread {
            try {
                // the app has just stopped MicService: wait (at most 1.5 s) until it has really let go of the microphone
                var waited = 0
                while (MicService.running() && waited < 1500 && !cancel) { Thread.sleep(100); waited += 100 }
                Thread.sleep(300)
                val total = PHRASES.size * TAKES + OTHER.size
                var step = kept.values.sumOf { it.size } + keptNeg.size
                var micFails = 0

                /** One take: up to TRIES attempts; null = skipped. */
                fun capture(ask: String, window: Int, maxFrames: Int, minFrames: Int): ShortArray? {
                    for (attempt in 0 until TRIES) {
                        if (cancel) return null
                        onPrompt(if (attempt == 0) ask else "Awaaz saaf nahi aayi, phir se:\n$ask", minOf(step + 1, total), total)
                        Thread.sleep(700)
                        val rec = record(window, onLevel)
                        if (rec == null) { micFails++; Thread.sleep(400); continue }
                        val seg = VoiceSegmenter.extract(rec.second, rec.first, maxFrames)
                        if (seg != null && seg.size >= WakeDsp.HOP * minFrames) return seg
                    }
                    return null
                }

                for (p in PHRASES) {
                    val have = kept.getOrPut(p) { ArrayList() }
                    var i = have.size
                    while (i < TAKES) {
                        if (cancel) { onDone(null); return@Thread }
                        val s = capture("Beep ke baad bolo:\n\"$p\"  (${i + 1}/$TAKES)", 3500, 220, 25)
                        if (s != null) { have.add(s); step++ } // a take that failed 4 times is skipped, the rest go on
                        i++
                    }
                }
                if (cancel) { onDone(null); return@Thread }
                for (t in OTHER.drop(keptNeg.size)) {
                    if (cancel) { onDone(null); return@Thread }
                    val s = capture("Ab koi aur baat bolo (wake word nahi):\n\"$t\"", 5000, 450, 20)
                    if (s != null) { keptNeg.add(s); step++ }
                }
                if (cancel) { onDone(null); return@Thread }
                val short = kept.filter { it.value.size < MIN_OK }.keys
                if (short.isNotEmpty()) {
                    // Everything recorded so far stays saved: "Dobara try" only records what is missing.
                    onDone(if (micFails >= TRIES) "Mic khula nahi. Mic ki permission dekho aur dusri app (call/recorder) band karo, phir dobara try karo."
                           else "Kuch phrase saaf record nahi hue (${short.joinToString(", ")}). Shaant jagah par phone ko munh ke paas rakh kar dobara try karo.")
                    return@Thread
                }
                onPrompt("Seekh rahi hoon...", total, total)
                val model = WakeModel.train(kept, keptNeg)
                if (model == null) { onDone("Training nahi ho payi, dobara try karo."); return@Thread }
                model.save(WakeFiles.model(ctx))
                kept.clear(); keptNeg.clear()
                onDone("OK ${model.templates.size} templates, threshold ${"%.2f".format(model.threshold)}")
            } catch (e: Exception) { onDone("Training mein dikkat: ${e.javaClass.simpleName}") }
        }.start()
    }
}
