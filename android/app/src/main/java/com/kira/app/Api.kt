package com.kira.app

import android.content.Context
import org.json.JSONObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

class ApiResult(val code: Int, val json: JSONObject?) {
    val ok get() = code in 200..299
    val say: String get() = json?.optString("say").orEmpty().ifEmpty { json?.optString("error").orEmpty() }
}

private val pool = java.util.concurrent.Executors.newCachedThreadPool { r -> Thread(r, "kira-bg").apply { isDaemon = true } }
/** Runs on a shared background pool. An exception in a background job is logged, it no longer takes the whole app down. */
fun bg(block: () -> Unit) { pool.execute { try { block() } catch (e: Exception) { android.util.Log.w("KIRA", "bg job failed", e) } } }

/** Blocking calls: always run them inside bg { }. HTTPS only (cleartext is disabled in the manifest). */
object Api {
    /**
     * ONE shared client for every call. It keeps connections open and reuses them (HTTP/2 to Cloudflare), so a request no longer pays a new
     * TCP + TLS handshake each time (that was 0.3 to 1 second per call on mobile data). The pool is shared with the streaming client below.
     */
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS).readTimeout(45, TimeUnit.SECONDS).writeTimeout(30, TimeUnit.SECONDS)
        .connectionPool(okhttp3.ConnectionPool(4, 5, TimeUnit.MINUTES))
        .build()
    private val streamClient: OkHttpClient by lazy { client.newBuilder().readTimeout(90, TimeUnit.SECONDS).build() }
    private val JSON_TYPE = "application/json".toMediaType()
    private var lastWarm = 0L

    /** Opens the connection to the server in the background (at most every 4 minutes) so the first message of a session does not wait for the handshake. */
    fun warm(ctx: Context) {
        val now = System.currentTimeMillis()
        if (now - lastWarm < 240_000) return
        lastWarm = now
        bg {
            val s = Store(ctx)
            if (s.token.isEmpty()) return@bg
            try { client.newCall(Request.Builder().url(s.server + "/health").get().build()).execute().close() } catch (e: Exception) { /* only a warm-up */ }
        }
    }

    private fun build(s: Store, method: String, path: String, body: JSONObject?, auth: Boolean, sse: Boolean): Request {
        val b = Request.Builder().url(s.server + "/app" + path)
        if (auth) b.header("authorization", "Bearer " + s.token)
        if (s.persona.isNotEmpty()) b.header("x-kira-persona", s.persona)
        if (sse) { b.header("accept", "text/event-stream"); b.header("Accept-Encoding", "identity") } // identity: no compression, so every word reaches the phone as it is written
        val needsBody = method == "POST" || method == "PUT" || method == "PATCH"
        val rb = body?.toString()?.toRequestBody(JSON_TYPE) ?: if (needsBody) "".toRequestBody(JSON_TYPE) else null
        return b.method(method, rb).build()
    }

    /**
     * POST that returns a server-sent-event stream (chat/stream). onEvent(name, data) runs for every event as it arrives. Blocking: run inside bg { }.
     * Returns the HTTP code (0 = could not connect, or the caller cancelled the call). An error code means no event was read.
     */
    fun stream(ctx: Context, path: String, body: JSONObject, onCall: ((okhttp3.Call) -> Unit)? = null, onEvent: (String, JSONObject) -> Unit): Int {
        val s = Store(ctx)
        return try {
            val call = streamClient.newCall(build(s, "POST", path, body, true, true))
            onCall?.invoke(call) // v5.7: the caller can cancel() a stream that is too slow
            call.execute().use { resp ->
                val code = resp.code
                if (code !in 200..299) { if (code == 401) s.token = ""; return@use code }
                var name = ""
                val data = StringBuilder()
                val src = resp.body?.source() ?: return@use code
                while (true) {
                    val line = src.readUtf8Line() ?: break
                    when {
                        line.startsWith("event:") -> name = line.removePrefix("event:").trim()
                        line.startsWith("data:") -> data.append(line.removePrefix("data:").trim())
                        line.isEmpty() -> {
                            if (name.isNotEmpty() && data.isNotEmpty()) {
                                val j = try { JSONObject(data.toString()) } catch (e: Exception) { null }
                                if (j != null) onEvent(name, j)
                            }
                            name = ""; data.setLength(0)
                        }
                    }
                }
                code
            }
        } catch (e: Exception) {
            0
        }
    }

    fun call(ctx: Context, method: String, path: String, body: JSONObject? = null, auth: Boolean = true): ApiResult {
        val s = Store(ctx)
        return try {
            client.newCall(build(s, method, path, body, auth, false)).execute().use { resp ->
                val code = resp.code
                val text = resp.body?.string().orEmpty()
                if (code == 401 && auth) s.token = "" // revoked or wrong: ask to pair again
                ApiResult(code, try { JSONObject(text) } catch (e: Exception) { null })
            }
        } catch (e: Exception) {
            ApiResult(0, null)
        }
    }
}
