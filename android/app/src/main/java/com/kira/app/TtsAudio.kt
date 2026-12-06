package com.kira.app

import android.media.MediaCodec
import android.media.MediaDataSource
import android.media.MediaExtractor
import android.media.MediaFormat
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * v5.13: what /app/tts sends back is either {"pcm": base64 16-bit mono, "rate"} (Gemini, Chirp) or {"mp3": base64, "rate"} (Edge TTS).
 * Everything after this works with PCM only (playing, saved copies), so an MP3 is decoded here, on the phone, with Android's own decoder (no library needed).
 */
object TtsAudio {
    /** (16-bit mono PCM, sample rate) from a /tts reply, or null when there is no usable sound. Call on a background thread. */
    fun fromJson(j: JSONObject?): Pair<ByteArray, Int>? {
        if (j == null) return null
        val pcm = j.optString("pcm").orEmpty()
        if (pcm.isNotEmpty()) return Pair(Base64.decode(pcm, Base64.DEFAULT), j.optInt("rate", 24000))
        val mp3 = j.optString("mp3").orEmpty()
        if (mp3.isNotEmpty()) return decodeMp3(Base64.decode(mp3, Base64.DEFAULT))
        return null
    }

    /** True when the reply has any sound at all (pcm or mp3). */
    fun has(j: JSONObject?): Boolean = j != null && (j.optString("pcm").orEmpty().isNotEmpty() || j.optString("mp3").orEmpty().isNotEmpty())

    /** MP3 bytes to (16-bit mono PCM, sample rate). Stereo is mixed down to mono. Null if the decoder cannot read it. */
    fun decodeMp3(mp3: ByteArray): Pair<ByteArray, Int>? {
        val ex = MediaExtractor()
        var codec: MediaCodec? = null
        try {
            ex.setDataSource(object : MediaDataSource() {
                override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
                    if (position >= mp3.size) return -1
                    val n = minOf(size, mp3.size - position.toInt())
                    System.arraycopy(mp3, position.toInt(), buffer, offset, n)
                    return n
                }
                override fun getSize(): Long = mp3.size.toLong()
                override fun close() {}
            })
            var track = -1
            var fmt: MediaFormat? = null
            for (i in 0 until ex.trackCount) {
                val f = ex.getTrackFormat(i)
                if ((f.getString(MediaFormat.KEY_MIME) ?: "").startsWith("audio/")) { track = i; fmt = f; break }
            }
            if (track < 0 || fmt == null) return null
            ex.selectTrack(track)
            val c = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME)!!)
            codec = c
            c.configure(fmt, null, null, 0)
            c.start()
            val out = ByteArrayOutputStream(mp3.size * 12)
            var rate = if (fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 24000
            var channels = if (fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 1
            val info = MediaCodec.BufferInfo()
            var inDone = false
            var outDone = false
            var idle = 0
            while (!outDone && idle < 400) {
                if (!inDone) {
                    val ii = c.dequeueInputBuffer(10_000)
                    if (ii >= 0) {
                        val buf = c.getInputBuffer(ii)!!
                        val n = ex.readSampleData(buf, 0)
                        if (n < 0) { c.queueInputBuffer(ii, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inDone = true }
                        else { c.queueInputBuffer(ii, 0, n, ex.sampleTime, 0); ex.advance() }
                    }
                }
                val oi = c.dequeueOutputBuffer(info, 10_000)
                when {
                    oi >= 0 -> {
                        idle = 0
                        val ob = c.getOutputBuffer(oi)!!
                        if (info.size > 0) {
                            ob.position(info.offset); ob.limit(info.offset + info.size)
                            val raw = ByteArray(info.size); ob.get(raw)
                            out.write(if (channels == 2) mixToMono(raw) else raw)
                        }
                        c.releaseOutputBuffer(oi, false)
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outDone = true
                    }
                    oi == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        val nf = c.outputFormat
                        if (nf.containsKey(MediaFormat.KEY_SAMPLE_RATE)) rate = nf.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                        if (nf.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) channels = nf.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                    }
                    else -> idle++
                }
            }
            val pcm = out.toByteArray()
            return if (pcm.size < 200) null else Pair(pcm, rate)
        } catch (e: Exception) {
            return null
        } finally {
            try { codec?.stop() } catch (e: Exception) {}
            try { codec?.release() } catch (e: Exception) {}
            try { ex.release() } catch (e: Exception) {}
        }
    }

    private fun mixToMono(st: ByteArray): ByteArray {
        val frames = st.size / 4
        val m = ByteArray(frames * 2)
        for (i in 0 until frames) {
            val l = (st[i * 4].toInt() and 0xFF) or (st[i * 4 + 1].toInt() shl 8)
            val r = (st[i * 4 + 2].toInt() and 0xFF) or (st[i * 4 + 3].toInt() shl 8)
            val v = (l.toShort().toInt() + r.toShort().toInt()) / 2
            m[i * 2] = (v and 0xFF).toByte(); m[i * 2 + 1] = ((v shr 8) and 0xFF).toByte()
        }
        return m
    }
}
