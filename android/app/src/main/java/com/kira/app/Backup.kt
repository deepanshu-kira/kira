package com.kira.app

import android.content.Context
import org.json.JSONObject
import java.io.File

/**
 * App backup file (JSON). Holds what is hard to recreate: the wake-word voice templates Boss trained (only numbers, never a recording),
 * sensitivity, AI choice, voice and server address. It never holds the pairing token, the Picovoice key or any other secret.
 * Server data (notes, tasks, memory ...) has its own backup in the dashboard (Backup > Backup download).
 */
object AppBackup {
    const val MAX_BYTES = 5_000_000

    fun build(ctx: Context): String {
        val s = Store(ctx)
        val f = WakeFiles.model(ctx)
        val o = JSONObject().put("kira_backup", 1).put("time", System.currentTimeMillis())
            .put("wake_sens", s.wakeSens.toDouble()).put("persona", s.persona).put("voice", s.voice).put("server", s.server).put("sleep", s.sleep)
        if (f.exists() && WakeModel.load(f) != null) o.put("wake_model", f.readText())
        return o.toString()
    }

    fun hasWake(ctx: Context) = WakeFiles.model(ctx).exists() && WakeFiles.trained(ctx)

    /** Returns a short message for Boss. Nothing is overwritten unless the backup file is valid. */
    fun restore(ctx: Context, text: String): String {
        if (text.length > MAX_BYTES) return "Ye file bahut badi hai, ye KIRA ka backup nahi lagta."
        val o = try { JSONObject(text) } catch (e: Exception) { return "Ye KIRA ka backup file nahi hai." }
        if (o.optInt("kira_backup", 0) != 1) return "Ye KIRA ka backup file nahi hai."
        val s = Store(ctx)
        var wake = false
        val model = o.optString("wake_model")
        if (model.isNotEmpty()) {
            val tmp = File(ctx.cacheDir, "wake_restore.txt")
            try {
                tmp.writeText(model)
                if (WakeModel.load(tmp) == null) return "Backup mein wake word ki awaaz kharab hai, kuch wapas nahi kiya."
                tmp.copyTo(WakeFiles.model(ctx), overwrite = true)
                wake = true
            } catch (e: Exception) { return "Wake word wapas nahi aa paya." } finally { tmp.delete() }
        }
        if (o.has("wake_sens")) s.wakeSens = o.optDouble("wake_sens", 1.0).toFloat().coerceIn(0.5f, 2f)
        if (o.has("persona")) s.persona = o.optString("persona")
        if (o.has("voice")) s.voice = o.optString("voice").take(120)
        if (o.has("sleep")) s.sleep = o.optBoolean("sleep")
        val server = o.optString("server")
        if (s.token.isEmpty() && server.startsWith("https://")) s.server = server // a new phone: bring the server address back, pairing still needed
        return (if (wake) "Wake word ki awaaz wapas aa gayi. " else "Backup mein wake word nahi tha. ") + "Settings bhi wapas aa gayi."
    }
}
