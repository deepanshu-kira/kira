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
    fun call(ctx: Context, method: String, path: String, body: JSONObject? = null, auth: Boolean = true): ApiResult {
        val s = Store(ctx)
        val conn = URL(s.server + "/app" + path).openConnection() as HttpURLConnection
        return try {
            conn.requestMethod = method
            conn.connectTimeout = 15000
            conn.readTimeout = 45000
            conn.setRequestProperty("content-type", "application/json")
            if (auth) conn.setRequestProperty("authorization", "Bearer " + s.token)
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
