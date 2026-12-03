package com.kira.app

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.provider.OpenableColumns
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * YouTube upload from the phone. The Worker only creates a one-time upload session (after Boss approved the exact title, caption, tags);
 * the phone then sends the video file straight to YouTube. No Google token ever reaches the phone.
 */
object YtUpload {
    const val REQ_PICK_FOR_SESSION = 78   // a session is waiting, pick the video for it
    const val REQ_PICK_NEW = 79           // start a new upload: pick the video, then fill title/caption/tags

    class FileInfo(val name: String, val size: Long, val mime: String, val short: Boolean)

    fun describe(ctx: Context, uri: Uri): FileInfo {
        var name = "video"; var size = -1L
        try {
            ctx.contentResolver.query(uri, null, null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); val si = c.getColumnIndex(OpenableColumns.SIZE)
                    if (ni >= 0) name = c.getString(ni) ?: name
                    if (si >= 0 && !c.isNull(si)) size = c.getLong(si)
                }
            }
        } catch (_: Exception) { }
        val mime = ctx.contentResolver.getType(uri)?.takeIf { it.startsWith("video/") } ?: "video/mp4"
        // A Short is a vertical (or square) video of 3 minutes or less.
        var short = false
        try {
            val m = MediaMetadataRetriever()
            m.setDataSource(ctx, uri)
            val dur = m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
            var w = m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
            var h = m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
            val rot = m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
            if (rot == 90 || rot == 270) { val t = w; w = h; h = t }
            m.release()
            short = dur in 1..180_000 && h >= w && w > 0
        } catch (_: Exception) { }
        return FileInfo(name, size, mime, short)
    }

    fun remember(ctx: Context, ref: String, uri: Uri) { Store(ctx).put("ytref_$ref", uri.toString()) }

    fun hasPending(ctx: Context) = Store(ctx).get("yt_session").isNotEmpty()

    /** The server approved an upload. Start now if the video was already chosen, otherwise ask Boss to choose it. */
    fun onQueued(ctx: Context, session: String, ref: String, title: String): PhoneActions.Result {
        val s = Store(ctx)
        val saved = if (ref.isNotEmpty()) s.get("ytref_$ref") else ""
        if (saved.isNotEmpty()) {
            if (start(ctx, Uri.parse(saved), session, title)) { s.remove("ytref_$ref"); return PhoneActions.Result(true, "upload shuru") }
            s.put("yt_session", session); s.put("yt_title", title); s.put("yt_uri", saved)
            Notifs.show(ctx, "KIRA: YouTube upload", "Upload shuru karne ke liye tap karo", Intent(ctx, MainActivity::class.java).putExtra("ytgo", true))
            return PhoneActions.Result(true, "notification bheji, tap karne par upload shuru hoga")
        }
        s.put("yt_session", session); s.put("yt_title", title); s.remove("yt_uri")
        Notifs.show(ctx, "KIRA: YouTube upload", "Video chuno: '${title.ifEmpty { "video" }}' ke liye tap karo", Intent(ctx, MainActivity::class.java).putExtra("ytgo", true))
        return PhoneActions.Result(true, "video chunne ke liye notification bheji")
    }

    /** Starts the background upload. Returns false if Android refuses to start it from the background. */
    fun start(ctx: Context, uri: Uri, session: String, title: String): Boolean {
        return try {
            val i = Intent(ctx, UploadService::class.java).putExtra("uri", uri.toString()).putExtra("session", session).putExtra("title", title)
            ctx.startForegroundService(i)
            Store(ctx).remove("yt_session"); Store(ctx).remove("yt_title"); Store(ctx).remove("yt_uri")
            true
        } catch (_: Exception) { false }
    }

    private fun open(session: String, method: String): HttpURLConnection {
        val c = URL(session).openConnection() as HttpURLConnection
        c.requestMethod = method; c.connectTimeout = 20000; c.readTimeout = 60000
        return c
    }

    /** Asks YouTube how many bytes it already has (a broken upload can continue instead of starting again). -1 = already finished. */
    private fun resumeOffset(session: String, size: Long): Long {
        val c = open(session, "PUT")
        return try {
            c.doOutput = true; c.setFixedLengthStreamingMode(0)
            c.setRequestProperty("Content-Range", "bytes */$size")
            val code = c.responseCode
            if (code == 200 || code == 201) -1L
            else if (code == 308) (c.getHeaderField("Range")?.substringAfter("-")?.toLongOrNull()?.plus(1) ?: 0L)
            else 0L
        } catch (_: Exception) { 0L } finally { c.disconnect() }
    }

    class Outcome(val ok: Boolean, val text: String, val videoId: String = "")

    /** Blocking. Call from a background thread. */
    fun run(ctx: Context, uri: Uri, session: String, progress: (Int) -> Unit): Outcome {
        val info = describe(ctx, uri)
        var size = info.size
        if (size <= 0) size = try { ctx.contentResolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: -1L } catch (_: Exception) { -1L }
        if (size <= 0) return Outcome(false, "Video ka size nahi mila")
        var lastError = "Network toot gaya"
        for (attempt in 1..4) {
            var offset = if (attempt == 1) 0L else resumeOffset(session, size)
            if (offset < 0) return Outcome(true, "Upload pehle hi poora ho chuka tha")
            val c = open(session, "PUT")
            try {
                c.doOutput = true
                c.setFixedLengthStreamingMode(size - offset)
                c.setRequestProperty("Content-Type", info.mime)
                c.setRequestProperty("Content-Range", "bytes $offset-${size - 1}/$size")
                ctx.contentResolver.openInputStream(uri)?.use { input ->
                    var skip = offset
                    while (skip > 0) { val s = input.skip(skip); if (s <= 0) break; skip -= s }
                    val buf = ByteArray(256 * 1024)
                    var sent = offset; var lastPct = -1
                    c.outputStream.use { out ->
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            out.write(buf, 0, n); sent += n
                            val pct = (sent * 100 / size).toInt()
                            if (pct != lastPct) { lastPct = pct; progress(pct) }
                        }
                    }
                } ?: return Outcome(false, "Video file khul nahi payi")
                val code = c.responseCode
                val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
                if (code == 200 || code == 201) {
                    val id = try { JSONObject(text).optString("id") } catch (_: Exception) { "" }
                    return Outcome(true, "Upload ho gaya", id)
                }
                lastError = "YouTube ne mana kiya ($code)"
                if (code in 400..499 && code != 408 && code != 429) return Outcome(false, lastError) // retrying will not help
            } catch (e: IOException) {
                lastError = "Network toot gaya"
            } finally { c.disconnect() }
        }
        return Outcome(false, "$lastError. Dobara try karne ke liye Telegram par upload dubara bhejo.")
    }
}

/** Foreground service so a long upload keeps going when the screen is off or the app is closed. */
class UploadService : Service() {
    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(i: Intent?, flags: Int, startId: Int): Int {
        val uri = i?.getStringExtra("uri")?.let { Uri.parse(it) }
        val session = i?.getStringExtra("session").orEmpty()
        val title = i?.getStringExtra("title").orEmpty()
        if (uri == null || session.isEmpty()) { stopSelf(startId); return START_NOT_STICKY }
        Notifs.channels(this)
        val first = progressNote(title, 0)
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, first, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(ID, first)
        Thread {
            val r = YtUpload.run(this, uri, session) { pct ->
                getSystemService(android.app.NotificationManager::class.java).notify(ID, progressNote(title, pct))
            }
            stopForeground(STOP_FOREGROUND_REMOVE)
            val open = if (r.videoId.isNotEmpty()) Intent(Intent.ACTION_VIEW, Uri.parse("https://studio.youtube.com/video/${r.videoId}/edit")) else Intent(this, MainActivity::class.java)
            Notifs.show(this, if (r.ok) "KIRA: upload ho gaya" else "KIRA: upload nahi hua", if (r.ok) "${title.ifEmpty { "Video" }} YouTube par hai (jo privacy aapne chuni thi). Tap karke Studio kholo." else r.text, open)
            stopSelf(startId)
        }.start()
        return START_NOT_STICKY
    }

    private fun progressNote(title: String, pct: Int): Notification =
        Notification.Builder(this, Notifs.CH_SVC).setSmallIcon(android.R.drawable.stat_sys_upload).setContentTitle("KIRA: YouTube upload")
            .setContentText("${title.ifEmpty { "video" }}  $pct%").setProgress(100, pct, false).setOngoing(true).build()

    companion object { private const val ID = 8 }
}
