package com.kira.app

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class ApiResult(val code: Int, val json: JSONObject?) {
    val ok get() = code in 200..299
    val say: String get() = json?.optString("say").orEmpty().ifEmpty { json?.optString("error").orEmpty() }
}

fun bg(block: () -> Unit) { Thread(block).start() }

/** Blocking calls: always run them inside bg { }. HTTPS only (cleartext is disabled in the manifest). */
object Api {
    /**
     * POST that returns a server-sent-event stream (chat/stream). onEvent(name, data) runs for every event as it arrives. Blocking: run inside bg { }.
     * Returns the HTTP code (0 = could not connect). An error code means no event was read.
     */
    fun stream(ctx: Context, path: String, body: JSONObject, onEvent: (String, JSONObject) -> Unit): Int {
        val s = Store(ctx)
        val conn = URL(s.server + "/app" + path).openConnection() as HttpURLConnection
        return try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 15000
            conn.readTimeout = 90000
            conn.setRequestProperty("content-type", "application/json")
            conn.setRequestProperty("accept", "text/event-stream")
            conn.setRequestProperty("authorization", "Bearer " + s.token)
            if (s.persona.isNotEmpty()) conn.setRequestProperty("x-kira-persona", s.persona)
            conn.doOutput = true; conn.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = conn.responseCode
            if (code !in 200..299) { if (code == 401) s.token = ""; return code }
            var name = ""
            val data = StringBuilder()
            conn.inputStream.bufferedReader().use { r ->
                while (true) {
                    val line = r.readLine() ?: break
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
            }
            code
        } catch (e: Exception) {
            0
        } finally {
            conn.disconnect()
        }
    }


    fun call(ctx: Context, method: String, path: String, body: JSONObject? = null, auth: Boolean = true): ApiResult {
        val s = Store(ctx)
        val conn = URL(s.server + "/app" + path).openConnection() as HttpURLConnection
        return try {
            conn.requestMethod = method
            conn.connectTimeout = 15000
            conn.readTimeout = 45000
            conn.setRequestProperty("content-type", "application/json")
            if (auth) conn.setRequestProperty("authorization", "Bearer " + s.token)
            if (s.persona.isNotEmpty()) conn.setRequestProperty("x-kira-persona", s.persona)
            if (body != null) { conn.doOutput = true; conn.outputStream.use { it.write(body.toString().toByteArray()) } }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            if (code == 401 && auth) s.token = "" // revoked or wrong: ask to pair again
            ApiResult(code, try { JSONObject(text) } catch (e: Exception) { null })
        } catch (e: Exception) {
            ApiResult(0, null)
        } finally {
            conn.disconnect()
        }
    }
}
