package com.kira.app

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.util.Base64
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

/**
 * Gemini Live voice (Phase 10). Talks to Gemini directly with a one-use token the Worker minted; the API key is never on the phone.
 * Every function call the model makes goes to the Worker (/app/live/tool) so approvals, lock policy and audit stay there.
 * Audio in: 16 kHz mono PCM. Audio out: 24 kHz mono PCM. Interruption: when the server says "interrupted" the playback buffer is flushed.
 * Use headphones if you want to interrupt by voice, otherwise the phone can hear itself. Runs only while the app is on screen.
 * NOT TESTED on a device: protocol details follow Google's Live API reference and need a first real run.
 */
class LiveClient(private val ctx: Context, private val ui: Listener, private val locked: () -> Boolean) {
    interface Listener {
        fun onState(text: String)
        fun onSpeaking(on: Boolean)
        fun onTurn(boss: String, kira: String)
        fun onApproval()
    }

    private val http = OkHttpClient.Builder().readTimeout(0, TimeUnit.MILLISECONDS).pingInterval(20, TimeUnit.SECONDS).build()
    @Volatile private var running = false
    @Volatile private var ready = false
    private var ws: WebSocket? = null
    private var token = ""
    private var model = ""
    private var wsUrl = ""
    private var handle: String? = null
    private var retries = 0
    private var rec: AudioRecord? = null
    private var track: AudioTrack? = null
    private val said = StringBuilder()
    private val heard = StringBuilder()

    val active get() = running

    fun start() {
        if (running) return
        running = true
        ui.onState("Live: jud rahi hoon...")
        bg {
            val r = Api.call(ctx, "POST", "/live/token", JSONObject())
            val j = r.json
            if (!r.ok || j == null || !j.has("token")) { fail(r.say.ifEmpty { "Live voice nahi mili" }); return@bg }
            token = j.getString("token"); model = j.getString("model"); wsUrl = j.getString("ws")
            connect()
            watchStop()
        }
    }

    fun stop() {
        running = false; ready = false
        try { rec?.stop() } catch (e: Exception) {}
        rec?.release(); rec = null
        try { track?.stop() } catch (e: Exception) {}
        track?.release(); track = null
        ws?.close(1000, "bye"); ws = null
        ui.onSpeaking(false)
        ui.onState("Live band")
    }

    private fun fail(msg: String) { stop(); ui.onState(msg) }

    private fun connect() {
        val url = wsUrl + "?access_token=" + URLEncoder.encode(token, "UTF-8")
        ws = http.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
            override fun onOpen(w: WebSocket, response: Response) {
                val setup = JSONObject().put("model", "models/$model")
                    .put("generationConfig", JSONObject().put("responseModalities", JSONArray().put("AUDIO")).put("speechConfig", JSONObject().put("voiceConfig", JSONObject().put("prebuiltVoiceConfig", JSONObject().put("voiceName", "Aoede")))))
                    .put("sessionResumption", JSONObject().apply { handle?.let { put("handle", it) } })
                    .put("inputAudioTranscription", JSONObject()).put("outputAudioTranscription", JSONObject())
                w.send(JSONObject().put("setup", setup).toString())
            }
            override fun onMessage(w: WebSocket, text: String) = handleMessage(text)
            override fun onMessage(w: WebSocket, bytes: ByteString) = handleMessage(bytes.utf8())
            override fun onClosed(w: WebSocket, code: Int, reason: String) { if (running && w === ws) reconnect() }
            override fun onFailure(w: WebSocket, t: Throwable, response: Response?) { if (running && w === ws) reconnect() }
        })
    }

    /** Google ends a connection about every 10 minutes: reconnect with the saved resumption handle. */
    private fun reconnect() {
        ready = false
        if (retries++ >= 3) { fail("Live connection toot gayi"); return }
        ui.onState("Live: dobara jud rahi hoon...")
        bg { Thread.sleep(800); if (running) connect() }
    }

    private fun handleMessage(raw: String) {
        val m = try { JSONObject(raw) } catch (e: Exception) { return }
        if (m.has("setupComplete")) { ready = true; retries = 0; startAudio(); ui.onState("Live: bolo"); return }
        m.optJSONObject("sessionResumptionUpdate")?.let { if (it.optBoolean("resumable", true) && it.has("newHandle")) handle = it.getString("newHandle") }
        if (m.has("goAway")) { ws?.close(1000, "resume"); return }
        m.optJSONObject("toolCall")?.optJSONArray("functionCalls")?.let { calls ->
            for (i in 0 until calls.length()) runTool(calls.getJSONObject(i))
        }
        val sc = m.optJSONObject("serverContent") ?: return
        sc.optJSONObject("inputTranscription")?.optString("text")?.let { heard.append(it) }
        sc.optJSONObject("outputTranscription")?.optString("text")?.let { said.append(it) }
        if (sc.optBoolean("interrupted")) { track?.pause(); track?.flush(); track?.play(); ui.onSpeaking(false) }
        sc.optJSONObject("modelTurn")?.optJSONArray("parts")?.let { parts ->
            for (i in 0 until parts.length()) {
                val d = parts.getJSONObject(i).optJSONObject("inlineData")?.optString("data").orEmpty()
                if (d.isNotEmpty()) { ui.onSpeaking(true); val pcm = Base64.decode(d, Base64.DEFAULT); track?.write(pcm, 0, pcm.size) }
            }
        }
        if (sc.optBoolean("turnComplete")) {
            ui.onSpeaking(false)
            ui.onTurn(heard.toString().trim(), said.toString().trim()); heard.clear(); said.clear()
        }
    }

    private fun runTool(call: JSONObject) {
        val id = call.optString("id"); val name = call.optString("name")
        bg {
            val r = Api.call(ctx, "POST", "/live/tool", JSONObject().put("name", name).put("args", call.optJSONObject("args") ?: JSONObject()).put("locked", locked()))
            val text = r.json?.optString("text").orEmpty().ifEmpty { "tool nahi chala" }
            if ((r.json?.optJSONObject("pending")) != null) ui.onApproval()
            val resp = JSONObject().put("id", id).put("name", name).put("response", JSONObject().put("result", text))
            ws?.send(JSONObject().put("toolResponse", JSONObject().put("functionResponses", JSONArray().put(resp))).toString())
            OutboxSync.run(ctx)
        }
    }

    private fun startAudio() {
        if (rec != null) return
        val inRate = 16000
        val minIn = AudioRecord.getMinBufferSize(inRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val r = AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, inRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(minIn, 6400))
        if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(r.audioSessionId)?.enabled = true
        rec = r
        val outRate = 24000
        val minOut = AudioTrack.getMinBufferSize(outRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
        track = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAudioFormat(AudioFormat.Builder().setSampleRate(outRate).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setBufferSizeInBytes(minOut * 4).setTransferMode(AudioTrack.MODE_STREAM).build().also { it.play() }
        r.startRecording()
        Thread {
            val buf = ByteArray(3200) // 100 ms
            while (running) {
                val n = r.read(buf, 0, buf.size)
                if (n > 0 && ready) {
                    val audio = JSONObject().put("data", Base64.encodeToString(buf, 0, n, Base64.NO_WRAP)).put("mimeType", "audio/pcm;rate=16000")
                    ws?.send(JSONObject().put("realtimeInput", JSONObject().put("audio", audio)).toString())
                }
            }
        }.start()
    }

    /** KIRA STOP (from Telegram, dashboard or app) must end a running Live session. */
    private fun watchStop() {
        Thread {
            while (running) {
                try { Thread.sleep(30_000) } catch (e: InterruptedException) { return@Thread }
                if (!running) return@Thread
                val r = Api.call(ctx, "GET", "/state")
                if (r.json?.optBoolean("stopped") == true) { fail("STOP mode: Live band"); return@Thread }
            }
        }.start()
    }
}
