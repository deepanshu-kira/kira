package com.kira.app

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent

/**
 * v5.9.1: music control. Official media keys only (they reach whichever player is active), no extra permission.
 * hush()/restore(): when the wake word is heard while music plays, KIRA stops the music so she can hear Boss, and starts it again when she is done.
 * An explicit command from Boss ("gaana band karo", "music on") calls forget(), so she never restarts music he switched off himself.
 */
object MediaCtl {
    @Volatile private var hushed = false

    private fun audio(ctx: Context) = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    fun playing(ctx: Context): Boolean = try { audio(ctx).isMusicActive } catch (_: Exception) { false }

    fun send(ctx: Context, code: Int) {
        val am = audio(ctx)
        am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
    }

    fun hush(ctx: Context) {
        try { if (!hushed && playing(ctx)) { send(ctx, KeyEvent.KEYCODE_MEDIA_PAUSE); hushed = true } } catch (_: Exception) { }
    }

    fun restore(ctx: Context) {
        if (!hushed) return
        hushed = false
        try { send(ctx, KeyEvent.KEYCODE_MEDIA_PLAY) } catch (_: Exception) { }
    }

    fun forget() { hushed = false }

    /**
     * Some players ignore the pause key. Asking for audio focus for a moment makes well-behaved players stop by themselves
     * (permanent focus, so they do not start again on their own when it is given back).
     */
    fun takeFocus(ctx: Context) {
        try {
            val am = audio(ctx)
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setOnAudioFocusChangeListener { }.build()
            if (am.requestAudioFocus(req) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED)
                Handler(Looper.getMainLooper()).postDelayed({ try { am.abandonAudioFocusRequest(req) } catch (_: Exception) { } }, 1500)
        } catch (_: Exception) { }
    }
}
