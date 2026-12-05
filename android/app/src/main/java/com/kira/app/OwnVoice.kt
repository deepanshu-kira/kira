package com.kira.app

import android.content.Context
import android.content.res.AssetManager
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipInputStream

/**
 * v5.8.2: KIRA's own, permanent voice. A neural Hindi text-to-speech model that lives on the phone and runs with sherpa-onnx.
 * Same voice every time: no token, no server, no daily limit, no internet.
 *
 * Two parts must be present (see docs/OWN_VOICE.md):
 *  1) the engine (sherpa-onnx native libraries + Kotlin API) added at build time, otherwise [SherpaBridge.available] is false;
 *  2) a voice pack (model .onnx + tokens.txt [+ lexicon.txt] [+ espeak-ng-data/]) in the app's "voice" folder, installed from a .zip link inside the app.
 * If either is missing KIRA simply keeps using her old voices.
 */
object OwnVoice {
    class Pack(val model: File, val tokens: File, val lexicon: File?, val espeak: File?)

    private val lock = Any()
    /** Why the last attempt to make a voice failed (shown in the status and in the test). */
    @Volatile var lastError: String = ""
    fun err(): String = listOf(lastError, SherpaBridge.lastError).filter { it.isNotEmpty() }.joinToString(" | ")
    @Volatile private var loadedKey: String? = null
    @Volatile private var memoAt = 0L
    @Volatile private var memo = false

    /** App's private-but-visible folder (Android/data/com.kira.app/files/voice): a pack can also be copied here by USB. */
    fun dir(ctx: Context): File = File(ctx.getExternalFilesDir(null) ?: ctx.filesDir, "voice").also { it.mkdirs() }

    fun find(ctx: Context): Pack? {
        val root = dir(ctx)
        val dirs = listOf(root) + (root.listFiles()?.filter { it.isDirectory } ?: emptyList())
        for (d in dirs) {
            val files = d.listFiles() ?: continue
            val model = files.filter { it.isFile && it.name.endsWith(".onnx") }.sortedBy { it.name }.firstOrNull() ?: continue
            val tokens = File(d, "tokens.txt").takeIf { it.isFile } ?: continue
            val lex = File(d, "lexicon.txt").takeIf { it.isFile }
            val esp = File(d, "espeak-ng-data").takeIf { it.isDirectory }
                ?: File(root, "espeak-ng-data").takeIf { it.isDirectory }
                ?: dirs.map { File(it, "espeak-ng-data") }.firstOrNull { it.isDirectory }
            return Pack(model, tokens, lex, esp)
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
            "\nVoice pack: " + (if (p != null) "installed (${p.model.name}, ${p.model.length() / 1_000_000} MB)" else "nahi hai") +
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

    /** True when a built-in voice was installed just now. Does nothing when a voice is already there (a pack Boss downloaded is never overwritten). */
    fun installBundled(ctx: Context): Boolean {
        if (!SherpaBridge.available || installed(ctx)) return false
        val top = try { ctx.assets.list("voice") } catch (e: Exception) { null }
        if (top == null || top.isEmpty()) return false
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

    /** One sentence -> 16-bit mono PCM and the sample rate to play it at. Null = not possible (no engine, no pack, or a text this model cannot say), the caller then uses another voice. */
    fun synth(ctx: Context, text: String): Pair<ByteArray, Int>? {
        if (!SherpaBridge.available) { lastError = "engine app mein nahi hai"; return null }
        val pack = find(ctx) ?: run { lastError = "voice pack nahi mila"; return null }
        val t = text.replace("…", "...").trim()
        if (t.isEmpty()) return null
        // A Devanagari-only model (no espeak data) stays silent on English words: let another voice say an English-only sentence.
        if (pack.espeak == null && !hasDevanagari(t)) { lastError = "English text, par model ke saath espeak-ng-data nahi hai"; return null }
        lastError = ""
        val (tempo, pitch) = mood(t)
        // Pitch trick: play slightly faster/slower than generated and ask the model for the opposite tempo, so pitch changes and pace stays as wanted.
        val speed = (tempo / pitch).coerceIn(0.6f, 1.5f)
        synchronized(lock) {
            val key = pack.model.path + ":" + pack.model.lastModified()
            if (loadedKey != key) {
                loadedKey = null
                if (!SherpaBridge.load(pack.model.path, pack.tokens.path, pack.lexicon?.path ?: "", pack.espeak?.path ?: "")) return null
                loadedKey = key
            }
            val g = SherpaBridge.generate(t, speed) ?: return null
            val samples = g.first; val rate = g.second
            val pauseMs = if (t.endsWith("...") ) 350 else if (t.endsWith(",")) 120 else 180
            val tail = rate * pauseMs / 1000
            val out = ByteArray((samples.size + tail) * 2)
            for (i in samples.indices) {
                val v = (samples[i].coerceIn(-1f, 1f) * 32767f).toInt()
                out[i * 2] = (v and 0xff).toByte(); out[i * 2 + 1] = ((v shr 8) and 0xff).toByte()
            }
            return Pair(out, (rate * pitch).toInt())
        }
    }

    /** One real try: load the model and make a sentence. Returns "OK: ..." or "FAIL: <reason>" plus what is in the folder. Used by "Chalu + test". */
    fun selfTest(ctx: Context): String {
        val p = find(ctx) ?: return "FAIL: pack nahi mila\nFolder: " + dir(ctx).path
        val esp = p.espeak?.let { "haan (" + (it.listFiles()?.size ?: 0) + " cheezein)" } ?: "NAHI MILA"
        val info = "Model: " + p.model.name + ", " + p.model.length() / 1_000_000 + " MB\ntokens.txt: " + p.tokens.length() + " bytes\nespeak-ng-data: " + esp
        if (!SherpaBridge.available) return "FAIL: engine app mein nahi hai\n" + info
        lastError = ""
        val o = try { synth(ctx, "नमस्ते बॉस, मैं किरा हूँ।") } catch (e: Throwable) { lastError = "synth: " + e.javaClass.simpleName + ": " + (e.message ?: "").take(120); null }
        return if (o != null) "OK: awaaz ban gayi (" + o.first.size / 1000 + " KB, " + o.second + " Hz)\n" + info
        else "FAIL: " + err().ifEmpty { "karan nahi mila" } + "\n" + info
    }
}
