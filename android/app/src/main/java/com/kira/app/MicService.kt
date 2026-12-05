package com.kira.app

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.IBinder
import android.os.PowerManager
import android.provider.Settings

/** Wake word plug-in point. The built-in one is TemplateDetector (trained on Boss's own voice, see WakeDetector.kt). */
interface WakeWordDetector {
    /** Returns false when it cannot run (for example not trained yet). Must not record audio before it returns true. */
    fun start(onWake: () -> Unit): Boolean
    fun stop()
    /** Let go of the microphone for this many milliseconds (the speech recogniser needs it). */
    fun pause(ms: Long) {}
    /** Called (on the listener's own thread) when the microphone is taken back after a pause. */
    var onResume: (() -> Unit)?
        get() = null
        set(_) {}
}

/** Picks Boss's own trained detector first; the old Picovoice one only if its code is compiled in and a key is saved; else the do-nothing one. */
object WakeWordFactory {
    fun create(ctx: Context): WakeWordDetector {
        if (WakeFiles.trained(ctx)) return TemplateDetector(ctx)
        val key = Store(ctx).wakeKey
        if (key.isEmpty()) return NoModelDetector()
        return try {
            Class.forName("com.kira.app.PorcupineDetector").getConstructor(Context::class.java, String::class.java).newInstance(ctx, key) as WakeWordDetector
        } catch (e: Exception) { NoModelDetector() }
    }
}

class NoModelDetector : WakeWordDetector {
    override fun start(onWake: () -> Unit) = false
    override fun stop() {}
}

/**
 * Foreground service of type "microphone" with the always-visible notification and Pause / Sleep buttons that Android requires.
 * When the wake phrase is heard it opens KIRA and starts listening (needs "Display over other apps"; without it a notification appears and Boss taps it).
 */
class MicService : Service() {
    private var detector: WakeWordDetector = NoModelDetector()
    private var lock: PowerManager.WakeLock? = null
    @Volatile private var lastRevive = 0L

    companion object {
        @Volatile private var active: WakeWordDetector? = null
        /** The app is about to use the microphone itself (speech recogniser, live voice, meeting): the wake listener lets go of it. */
        fun pauseMic(ms: Long) { active?.pause(ms) }
        fun resumeMic() { active?.pause(0) }
        fun running() = active != null
    }

    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "SLEEP") { Store(this).sleep = true; stopSelf(); return START_NOT_STICKY }
        if (intent?.action == "PAUSE") { detector.stop(); stopSelf(); return START_NOT_STICKY }
        Notifs.channels(this)
        NetWatch.register(this)
        val sleepIntent = PendingIntent.getService(this, 1, Intent(this, MicService::class.java).setAction("SLEEP"), PendingIntent.FLAG_IMMUTABLE)
        val pauseIntent = PendingIntent.getService(this, 2, Intent(this, MicService::class.java).setAction("PAUSE"), PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(this, Notifs.CH_SVC).setSmallIcon(R.drawable.ic_notif).setContentTitle("KIRA sun rahi hai")
            .setContentText("Bolo: Hey Kira / Hello Kira / Kira / Suno Kira").setOngoing(true)
            .addAction(Notification.Action.Builder(null, "Pause", pauseIntent).build())
            .addAction(Notification.Action.Builder(null, "Sleep", sleepIntent).build()).build()
        // v5.9.4: Android 12+ refuses a microphone service that is started from the background (for example when the system restarts it after killing it): that used to crash the app.
        try { if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE) else startForeground(1, n) }
        catch (e: Exception) { stopSelf(); return START_NOT_STICKY }
        detector.stop()
        detector = WakeWordFactory.create(this)
        (detector as? TemplateDetector)?.onDead = { // the audio system dropped the mic: start a fresh listener (at most once in 30 s)
            val t = System.currentTimeMillis()
            if (t - lastRevive > 30_000) { lastRevive = t; try { startService(Intent(this, MicService::class.java)) } catch (_: Exception) { } }
        }
        detector.onResume = { MediaCtl.restore(applicationContext) } // music that KIRA stopped for the wake word starts again when she is done
        val running = detector.start { onWake() }
        if (!running) {
            Notifs.show(this, "KIRA", "Wake word abhi sikhaya nahi gaya. App > Settings > \"Wake word sikhao\" mein apni awaaz record karo. Tab tak Mic button ya widget use karo.")
            stopSelf()
            return START_NOT_STICKY
        }
        active = detector
        try { lock?.release() } catch (_: Exception) { } // v5.9.3: every restart of the service used to leave the old wake lock held for ever (battery)
        try { lock = (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kira:wake").also { it.acquire() } } catch (_: Exception) { }
        return START_STICKY
    }

    private fun onWake() {
        val canOpen = Settings.canDrawOverlays(this)
        // the speech recogniser takes the microphone now. Without the overlay permission only a notification appears: do not keep the mic off for long then.
        detector.pause(if (canOpen) 30_000 else 10_000)
        MediaCtl.hush(this)    // v5.9.1: music playing? stop it so KIRA can hear Boss (it restarts by itself afterwards)
        try {
            val tg = ToneGenerator(AudioManager.STREAM_MUSIC, 80); tg.startTone(ToneGenerator.TONE_PROP_ACK, 150)
            Handler(Looper.getMainLooper()).postDelayed({ try { tg.release() } catch (_: Exception) { } }, 400) // v5.9.3: the tone generator was never released (one leak per wake)
        } catch (_: Exception) { }
        Where.sync(this)
        val open = Intent(this, MainActivity::class.java).putExtra("listen", true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (canOpen) {
            try { startActivity(open); return } catch (_: Exception) { }
        }
        // Android 10+ does not let a background service open a screen without the "display over other apps" permission: show a notification instead.
        Notifs.show(this, "KIRA", "Haan Boss? Tap karke bolo.", open)
    }

    override fun onDestroy() {
        if (active === detector) active = null
        MediaCtl.restore(applicationContext)
        detector.stop(); try { lock?.release() } catch (_: Exception) { }; super.onDestroy()
    }
}
