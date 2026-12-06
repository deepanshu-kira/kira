package com.kira.app

import android.content.Context
import android.content.res.AssetManager
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipInputStream

/**
 * v5.8.2: KIRA's own, permanent voice. A neural text-to-speech model that lives on the phone and runs with sherpa-onnx.
 * Same voice every time: no token, no server, no daily limit, no internet.
 * v5.12: the model is now Kokoro-82M (int8): 4 Hindi voices + English voices in one pack (see [KokoroVoices]), numbers and short forms are
 * written out as words ([SpeechPrep]), the model is loaded and warmed up in the background, and sentences are made one after the other while the one before plays.
 * An old single-voice pack (Piper / MMS, a .zip) still works.
 *
 * Two parts must be present (see docs/OWN_VOICE.md):
 *  1) the engine (sherpa-onnx native libraries + Kotlin API) added at build time, otherwise [SherpaBridge.available] is false;
 *  2) a voice pack (model .onnx + tokens.txt [+ voices.bin, lexicon-us-en.txt, espeak-ng-data/]) in the app's "voice" folder: built into the APK or installed from a .zip link inside the app.
 * If either is missing KIRA simply keeps using her old voices.
 */
object OwnVoice {
    class Pack(val model: File, val tokens: File, val lexicon: File?, val espeak: File?, val voices: File? = null) { val kokoro: Boolean get() = voices != null }

    private val lock = Any()
    /** Why the last attempt to make a voice failed (shown in the status and in the test). */
    @Volatile var lastError: String = ""
    fun err(): String = listOf(lastError, SherpaBridge.lastError).filter { it.isNotEmpty() }.joinToString(" | ")
    @Volatile private var loadedKey: String? = null
    @Volatile private var memoAt = 0L
    @Volatile private var memo = false
    /** Speed of the last sentence: milliseconds spent making it divided by milliseconds of speech (below 1.0 = faster than speaking). */
    @Volatile var lastRtf = 0f

    /** App's private-but-visible folder (Android/data/com.kira.app/files/voice): a pack can also be copied here by USB. */
    fun dir(ctx: Context): File = File(ctx.getExternalFilesDir(null) ?: ctx.filesDir, "voice").also { it.mkdirs() }

    fun find(ctx: Context): Pack? {
        val root = dir(ctx)
        val dirs = listOf(root) + (root.listFiles()?.filter { it.isDirectory } ?: emptyList())
        for (d in dirs) {
            val files = d.listFiles() ?: continue
            val model = files.filter { it.isFile && it.name.endsWith(".onnx") }.sortedBy { it.name }.firstOrNull() ?: continue
            val tokens = File(d, "tokens.txt").takeIf { it.isFile } ?: continue
            val voices = File(d, "voices.bin").takeIf { it.isFile }
            val lex = (if (voices != null) File(d, "lexicon-us-en.txt") else File(d, "lexicon.txt")).takeIf { it.isFile }
            val esp = File(d, "espeak-ng-data").takeIf { it.isDirectory }
                ?: File(root, "espeak-ng-data").takeIf { it.isDirectory }
                ?: dirs.map { File(it, "espeak-ng-data") }.firstOrNull { it.isDirectory }
            return Pack(model, tokens, lex, esp, voices)
        }
        return null
    }

    fun installed(ctx: Context) = find(ctx) != null
    /** Engine built in AND a pack installed. Remembered for 3 s: the speaker asks this for every sentence. */
    fun ready(ctx: Context): Boolean {
        val now = System.currentTimeMillis()
        if (now - memoAt < 3_000) return memo
        memo = SherpaBridge.available && installed(ctx); memoAt = now
        return memo
    }
    private fun forget() { memoAt = 0L }

    fun status(ctx: Context): String {
        val p = find(ctx)
        return "Engine (app mein): " + (if (SherpaBridge.available) "haan" else "NAHI (docs/OWN_VOICE.md ke mutabiq jodna hoga, phir naya APK)") +
            "\nVoice pack: " + (if (p != null) "installed (${p.model.name}, ${p.model.length() / 1_000_000} MB" + (if (p.kokoro) ", Kokoro" else ", purana single-voice pack") + ")" else "nahi hai") +
            (if (p != null && p.kokoro) "\nAwaazein: Hindi " + Store(ctx).let { KokoroVoices.resolve(it.kokoroHi, it.persona, true).id } + ", English " + Store(ctx).let { KokoroVoices.resolve(it.kokoroEn, it.persona, false).id } + (if (lastRtf > 0f) "\nAakhri sentence ki speed: " + "%.2f".format(lastRtf) + " (1 se kam = bolne se tez banti hai)" else "") else "") +
            "\nFolder: " + dir(ctx).path +
            (if (p != null) "\nespeak-ng-data: " + (if (p.espeak != null) "haan" else "NAHI MILA") else "") +
            (if (err().isNotEmpty()) "\nAakhri error: " + err() else "")
    }

    fun delete(ctx: Context) {
        synchronized(lock) { SherpaBridge.release(); loadedKey = null }
        dir(ctx).deleteRecursively(); forget()
    }

    // ---- v5.8.2: a voice built into the APK (android/app/src/main/assets/voice, put there by `npm run voice:setup`) is copied to the voice folder on the first start.
    private fun copyAsset(am: AssetManager, path: String, out: File) {
        val kids = am.list(path)
        if (kids != null && kids.isNotEmpty()) { out.mkdirs(); for (k in kids) copyAsset(am, "$path/$k", File(out, k)) }
        else am.open(path).use { i -> out.outputStream().use { i.copyTo(it) } }
    }

    /** True when a built-in voice was installed just now. Does nothing when a Kokoro voice is already there (a pack Boss downloaded is never overwritten). */
    fun installBundled(ctx: Context): Boolean {
        if (!SherpaBridge.available) return false
        val top = try { ctx.assets.list("voice") } catch (e: Exception) { null }
        if (top == null || top.isEmpty()) return false
        // an old single-voice pack (Piper / MMS) is replaced once by the built-in Kokoro pack; anything else already installed stays
        val have = find(ctx)
        if (have != null && !(top.contains("voices.bin") && !have.kokoro)) return false
        synchronized(lock) { SherpaBridge.release(); loadedKey = null }
        val stage = File(dir(ctx).parentFile, "voice_new")
        return try {
            stage.deleteRecursively(); stage.mkdirs()
            for (n in top) copyAsset(ctx.assets, "voice/$n", File(stage, n))
            if (!(stage.listFiles()?.any { it.isFile && it.name.endsWith(".onnx") } == true && File(stage, "tokens.txt").isFile)) { stage.deleteRecursively(); false }
            else {
                val root = dir(ctx); root.deleteRecursively()
                if (!stage.renameTo(root)) { stage.copyRecursively(root, true); stage.deleteRecursively() }
                forget()
                val st = Store(ctx)
                if (st.get("ownAuto").isEmpty()) { st.ownVoice = true; st.put("ownAuto", "1") } // switched on once; Boss can switch it off in Settings
                true
            }
        } catch (e: Exception) { stage.deleteRecursively(); false }
    }

    // ---- download a voice pack (.zip with model.onnx + tokens.txt ...). Returns null on success, else a short error for the user.
    fun download(ctx: Context, url: String, progress: (String) -> Unit): String? {
        if (!url.startsWith("https://")) return "Link https:// se shuru hona chahiye"
        if (url.substringBefore('?').let { it.endsWith(".tar.bz2") || it.endsWith(".tar.gz") }) return "Yahan .zip chahiye (scripts/make-voice-pack.sh se banao)"
        val tmpZip = File(ctx.cacheDir, "voicepack.zip")
        val stage = File(dir(ctx).parentFile, "voice_new")
        try {
            stage.deleteRecursively()
            val c = URL(url).openConnection() as HttpURLConnection
            c.connectTimeout = 15_000; c.readTimeout = 30_000; c.instanceFollowRedirects = true
            if (c.responseCode !in 200..299) return "Link ne ${c.responseCode} diya"
            val total = c.contentLengthLong
            var got = 0L; var lastShown = 0L
            c.inputStream.use { i -> tmpZip.outputStream().use { o ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = i.read(buf); if (n < 0) break
                    o.write(buf, 0, n); got += n
                    if (got - lastShown > 1_000_000) { lastShown = got; progress("Awaaz download: ${got / 1_000_000}" + (if (total > 0) "/${total / 1_000_000}" else "") + " MB") }
                }
            } }
            progress("Awaaz kholi ja rahi hai...")
            stage.mkdirs()
            val base = stage.canonicalPath + File.separator
            ZipInputStream(tmpZip.inputStream().buffered()).use { z ->
                while (true) {
                    val e = z.nextEntry ?: break
                    val out = File(stage, e.name)
                    if (!out.canonicalPath.startsWith(base)) return "Zip mein galat path hai" // zip-slip guard
                    if (e.isDirectory) { out.mkdirs(); continue }
                    out.parentFile?.mkdirs()
                    out.outputStream().use { z.copyTo(it) }
                }
            }
            tmpZip.delete()
            val dirs = listOf(stage) + (stage.listFiles()?.filter { it.isDirectory } ?: emptyList())
            val ok = dirs.any { d -> (d.listFiles()?.any { it.isFile && it.name.endsWith(".onnx") } == true) && File(d, "tokens.txt").isFile }
            if (!ok) { stage.deleteRecursively(); return "Zip mein model (.onnx) ya tokens.txt nahi mila" }
            synchronized(lock) { SherpaBridge.release(); loadedKey = null }
            val root = dir(ctx); root.deleteRecursively()
            if (!stage.renameTo(root)) { stage.copyRecursively(root, true); stage.deleteRecursively() }
            forget()
            return null
        } catch (e: Exception) {
            stage.deleteRecursively(); tmpZip.delete()
            return "Download nahi hua: " + (e.message ?: e.javaClass.simpleName).take(80)
        }
    }

    // ---- speaking

    private fun hasDevanagari(t: String) = t.any { it in 'ऀ'..'ॿ' }

    /** Pace and pitch of one sentence, so the voice is not flat. Returns tempo (1.0 = normal) and pitch factor (1.0 = normal). */
    internal fun mood(t: String): Pair<Float, Float> {
        val s = t.trim()
        val soft = listOf("माफ", "सॉरी", "दुख", "अफ़सोस", "अफसोस", "sorry", "afsos")
        val happy = listOf("बधाई", "शानदार", "वाह", "मुबारक", "congrat", "badhai")
        val low = s.lowercase()
        return when {
            soft.any { low.contains(it) } -> 0.92f to 0.97f
            s.endsWith("...") || s.endsWith("…") -> 0.90f to 0.97f
            happy.any { low.contains(it) } || s.endsWith("!") -> 1.07f to 1.05f
            s.endsWith("?") -> 0.98f to 1.03f
            else -> 1.0f to 1.0f
        }
    }

    /** Threads for the model: more is not always faster on a phone (the small cores slow it down). */
    private fun threads(): Int {
        val c = Runtime.getRuntime().availableProcessors()
        return (if (c >= 8) 4 else if (c >= 6) 3 else 2).coerceAtMost(maxOf(c, 1))
    }

    /** The voice for a sentence: Boss's pick for that language, else KIRA's pairing for the AI persona (see [KokoroVoices]). */
    private fun voiceFor(st: Store, hindi: Boolean): KokoroVoices.V = KokoroVoices.resolve(if (hindi) st.kokoroHi else st.kokoroEn, st.persona, hindi)

    /** Saved sentences on the phone are kept per voice and speed, so changing either never replays an old one. Null = this pack does not make a cacheable voice. */
    fun cacheTag(ctx: Context, text: String): String {
        val p = find(ctx) ?: return "|own"
        if (!p.kokoro) return "|own"
        val st = Store(ctx)
        val v = voiceFor(st, hasDevanagari(text))
        return "|k:" + v.id + ":" + "%.2f".format(st.ownSpeed * KokoroVoices.baseSpeed(st.persona))
    }

    /** Loads the model and makes one tiny sentence now, in the background, so the first real answer does not wait for it. */
    fun warmUp(ctx: Context) {
        if (!ready(ctx)) return
        try { synth(ctx, "हाँ।") } catch (e: Throwable) { /* only a warm-up */ }
    }

    /** Pieces of one answer for the voice (first piece short, so the first words come out quickly). */
    fun chunks(text: String, first: Boolean): List<String> {
        if (!first) return SpeechPrep.chunks(text, 110)
        val c = SpeechPrep.chunks(text, 110)
        if (c.isEmpty() || c[0].length <= 60) return c
        val head = SpeechPrep.chunks(c[0], 60)
        return head + c.drop(1)
    }

    /**
     * One sentence -> 16-bit mono PCM and the sample rate to play it at. Null = not possible (no engine, no pack, or a text this model cannot say), the caller then uses another voice.
     * [force] = say it with exactly this Kokoro voice (used by the voice picker's preview).
     */
    fun synth(ctx: Context, text: String, force: KokoroVoices.V? = null): Pair<ByteArray, Int>? {
        if (!SherpaBridge.available) { lastError = "engine app mein nahi hai"; return null }
        val pack = find(ctx) ?: run { lastError = "voice pack nahi mila"; return null }
        val raw = text.replace("…", "...").trim()
        if (raw.isEmpty()) return null
        val hindi = hasDevanagari(raw)
        // An old Devanagari-only model (no espeak data) stays silent on English words: let another voice say an English-only sentence.
        if (!pack.kokoro && pack.espeak == null && !hindi) { lastError = "English text, par model ke saath espeak-ng-data nahi hai"; return null }
        val st = Store(ctx)
        val v = if (pack.kokoro) (force ?: voiceFor(st, hindi)) else null
        val t = if (pack.kokoro) SpeechPrep.forVoice(raw, hindi) else raw
        if (t.isEmpty()) return null
        lastError = ""
        val (tempo, pitch0) = mood(raw)
        // Kokoro has its own natural pitch: only the pace follows the mood. An old pack uses the pitch trick (play slightly faster/slower than generated and ask for the opposite tempo).
        val pitch = if (pack.kokoro) 1.0f else pitch0
        val speed = if (pack.kokoro) (tempo * st.ownSpeed * KokoroVoices.baseSpeed(st.persona)).coerceIn(0.6f, 1.5f) else (tempo / pitch).coerceIn(0.6f, 1.5f)
        synchronized(lock) {
            val key = pack.model.path + ":" + pack.model.lastModified()
            if (loadedKey != key) {
                loadedKey = null
                if (!SherpaBridge.load(pack.model.path, pack.tokens.path, pack.lexicon?.path ?: "", pack.espeak?.path ?: "", pack.voices?.path ?: "", threads())) return null
                loadedKey = key
            }
            val t0 = System.nanoTime()
            val g = SherpaBridge.generate(t, v?.sid ?: 0, speed) ?: return null
            val samples = g.first; val rate = g.second
            val ms = (System.nanoTime() - t0) / 1_000_000
            if (samples.isNotEmpty()) lastRtf = ms.toFloat() / (samples.size * 1000f / rate)
            val pauseMs = when {
                raw.endsWith("...") -> 320
                raw.endsWith(",") || raw.endsWith(";") || raw.endsWith(":") -> 90
                raw.endsWith("?") -> 200
                else -> 170
            }
            val tail = rate * pauseMs / 1000
            val out = ByteArray((samples.size + tail) * 2)
            for (i in samples.indices) {
                val x = (samples[i].coerceIn(-1f, 1f) * 32767f).toInt()
                out[i * 2] = (x and 0xff).toByte(); out[i * 2 + 1] = ((x shr 8) and 0xff).toByte()
            }
            return Pair(out, (rate * pitch).toInt())
        }
    }

    /** One real try: load the model and make a Hindi and an English sentence. Returns "OK: ..." or "FAIL: <reason>" plus what is in the folder. Used by "Chalu + test". */
    fun selfTest(ctx: Context): String {
        val p = find(ctx) ?: return "FAIL: pack nahi mila\nFolder: " + dir(ctx).path
        val esp = p.espeak?.let { "haan (" + (it.listFiles()?.size ?: 0) + " cheezein)" } ?: "NAHI MILA"
        val info = "Model: " + p.model.name + ", " + p.model.length() / 1_000_000 + " MB" + (if (p.kokoro) " (Kokoro)" else "") + "\ntokens.txt: " + p.tokens.length() + " bytes\nespeak-ng-data: " + esp
        if (!SherpaBridge.available) return "FAIL: engine app mein nahi hai\n" + info
        lastError = ""
        return try {
            val t0 = System.currentTimeMillis()
            val a = synth(ctx, "नमस्ते बॉस, मैं किरा हूँ।")
            val firstMs = System.currentTimeMillis() - t0 // includes loading the model when it was not loaded yet
            val rtfHi = lastRtf
            val b = if (a != null && p.kokoro) synth(ctx, "Hello Boss, I am Kira. You have fifteen hundred rupees left.") else null
            if (a == null) "FAIL: " + err().ifEmpty { "karan nahi mila" } + "\n" + info
            else "OK: awaaz ban gayi (" + a.first.size / 1000 + " KB, " + a.second + " Hz)\nPehla sentence (model load ke saath): " + firstMs + " ms\nSpeed Hindi: %.2f".format(rtfHi) +
                (if (b != null) ", English: %.2f".format(lastRtf) else "") + "  (1 se kam = bolne se tez banti hai, tab bolna ruk-ruk ke nahi hoga)\n" + info
        } catch (e: Throwable) { lastError = "synth: " + e.javaClass.simpleName + ": " + (e.message ?: "").take(120); "FAIL: " + err() + "\n" + info }
    }
}
