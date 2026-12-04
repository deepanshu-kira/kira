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
        val seg = VoiceSegmenter { s ->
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

/** Guided recording of Boss's wake phrases (and some normal speech, so the threshold can be set sensibly). Runs on a background thread. */
object WakeTrainer {
    val PHRASES = listOf("Hey Kira", "Hello Kira", "Kira", "Suno Kira")
    private val OTHER = listOf("Aaj mausam bahut accha hai", "Mujhe chai chahiye", "Kitne baje hain", "Naya video upload karo", "Meri baat suno bhai", "Phone ko charge par lagao")
    const val TAKES = 5
    @Volatile var cancel = false

    private fun record(ms: Int): ShortArray? {
        val min = AudioRecord.getMinBufferSize(WakeDsp.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val rec = try { AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, WakeDsp.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, max(min, 32000)) } catch (e: Exception) { return null }
        if (rec.state != AudioRecord.STATE_INITIALIZED) { rec.release(); return null }
        val out = ShortArray(WakeDsp.RATE * ms / 1000)
        try {
            rec.startRecording()
            var off = 0
            while (off < out.size && !cancel) { val n = rec.read(out, off, minOf(1600, out.size - off)); if (n <= 0) break; off += n }
        } finally { try { rec.stop() } catch (_: Exception) { }; rec.release() }
        return out
    }

    private fun beep() { try { ToneGenerator(android.media.AudioManager.STREAM_MUSIC, 70).startTone(ToneGenerator.TONE_PROP_BEEP, 120) } catch (_: Exception) { } }

    /** onPrompt(text, step, total); onDone(summary or null on failure/cancel). */
    fun run(ctx: Context, onPrompt: (String, Int, Int) -> Unit, onDone: (String?) -> Unit) {
        cancel = false
        Thread {
            val total = PHRASES.size * TAKES + 6
            var step = 0
            val samples = LinkedHashMap<String, MutableList<ShortArray>>()
            val negatives = ArrayList<ShortArray>()
            fun capture(ask: String): ShortArray? {
                for (attempt in 0 until 3) {
                    if (cancel) return null
                    onPrompt(if (attempt == 0) ask else "Awaaz saaf nahi aayi, phir se:\n$ask", step + 1, total)
                    Thread.sleep(900); beep(); Thread.sleep(150)
                    val clip = record(2600) ?: return null
                    val seg = VoiceSegmenter.extract(clip)
                    if (seg != null && seg.size >= WakeDsp.HOP * 25) return seg
                }
                return null
            }
            try {
                for (p in PHRASES) for (i in 1..TAKES) {
                    val s = capture("Beep ke baad bolo:\n\"$p\"  ($i/$TAKES)") ?: run { onDone(if (cancel) null else "Awaaz record nahi ho payi. Mic ki permission aur shaanti dekho."); return@Thread }
                    samples.getOrPut(p) { ArrayList() }.add(s); step++
                }
                for (t in OTHER) {
                    val s = capture("Ab koi aur baat bolo (wake word nahi):\n\"$t\"") ?: run { onDone(if (cancel) null else "Awaaz record nahi ho payi."); return@Thread }
                    negatives.add(s); step++
                }
                onPrompt("Seekh rahi hoon...", total, total)
                val model = WakeModel.train(samples, negatives)
                if (model == null) { onDone("Training nahi ho payi, dobara try karo."); return@Thread }
                model.save(WakeFiles.model(ctx))
                onDone("OK ${model.templates.size} templates, threshold ${"%.2f".format(model.threshold)}")
            } catch (e: Exception) { onDone("Training mein dikkat: ${e.javaClass.simpleName}") }
        }.start()
    }
}
