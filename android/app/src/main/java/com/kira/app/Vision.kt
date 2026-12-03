package com.kira.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/** EDITH: photos, screenshots, PDFs and shared links go to the Worker, which asks Gemini and returns text. Nothing is stored. */
object Vision {
    private const val MAX_PDF = 4_400_000
    private const val MAX_PX = 1600

    /** Returns (mime, base64) or null if the file cannot be used. Images are shrunk to 1600 px JPEG first. */
    fun read(ctx: Context, uri: Uri): Pair<String, String>? {
        val mime = ctx.contentResolver.getType(uri) ?: return null
        if (mime == "application/pdf") {
            val bytes = ctx.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
            return if (bytes.size <= MAX_PDF) mime to Base64.encodeToString(bytes, Base64.NO_WRAP) else null
        }
        if (!mime.startsWith("image/")) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        ctx.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sample > MAX_PX * 2) sample *= 2
        val bmp = ctx.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) } ?: return null
        val scale = MAX_PX.toFloat() / maxOf(bmp.width, bmp.height)
        val out = if (scale < 1f) Bitmap.createScaledBitmap(bmp, (bmp.width * scale).toInt(), (bmp.height * scale).toInt(), true) else bmp
        var q = 85
        while (true) {
            val baos = ByteArrayOutputStream()
            out.compress(Bitmap.CompressFormat.JPEG, q, baos)
            if (baos.size() <= MAX_PDF || q <= 40) return "image/jpeg" to Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
            q -= 15
        }
    }

    fun ask(ctx: Context, uri: Uri, question: String, locked: Boolean, done: (String) -> Unit) = bg {
        val f = read(ctx, uri)
        if (f == null) { done("Ye file nahi padh payi (photo ya 4 MB tak ki PDF chalegi)."); return@bg }
        val r = Api.call(ctx, "POST", "/vision", JSONObject().put("mime", f.first).put("data", f.second).put("question", question).put("locked", locked))
        done(r.json?.optString("answer").orEmpty().ifEmpty { r.say.ifEmpty { "Network ya server ka masla hai." } })
    }

    /** Bill photo for Live voice: the Worker reads it and holds a DRAFT for 15 minutes; Boss then says "bill save karo" in Live voice. Nothing is saved here. */
    fun bill(ctx: Context, uri: Uri, locked: Boolean, done: (String) -> Unit) = bg {
        if (locked) { done("Phone lock hai. Unlock karke bill bhejo."); return@bg }
        val f = read(ctx, uri)
        if (f == null || f.first == "application/pdf") { done("Bill ki photo (jpeg/png) chahiye."); return@bg }
        val r = Api.call(ctx, "POST", "/life/bill", JSONObject().put("mime", f.first).put("data", f.second).put("ack", true).put("hold", true))
        done(r.json?.optString("say").orEmpty().ifEmpty { r.json?.optString("error").orEmpty().ifEmpty { "Network ya server ka masla hai." } })
    }

    fun share(ctx: Context, text: String, locked: Boolean, done: (String) -> Unit) = bg {
        val isUrl = Regex("^https://\\S+$").matches(text.trim())
        val body = JSONObject().put("locked", locked).put(if (isUrl) "url" else "text", text.trim())
        val r = Api.call(ctx, "POST", "/share", body)
        done(r.json?.optString("summary").orEmpty().ifEmpty { r.say.ifEmpty { "Network ya server ka masla hai." } })
    }
}
