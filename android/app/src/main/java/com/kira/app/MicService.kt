package com.kira.app

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/** Wake word plug-in point. Implement this with a model you trained (openWakeWord, Apache-2.0 code). */
interface WakeWordDetector {
    /** Returns false when it cannot run (for example no model file). Must not record audio before it returns true. */
    fun start(onWake: () -> Unit): Boolean
    fun stop()
}

/** Picks the real detector when the Porcupine code is compiled in (keyword file present) and an AccessKey is saved, else the do-nothing one. */
object WakeWordFactory {
    fun create(ctx: android.content.Context): WakeWordDetector {
        val key = Store(ctx).wakeKey
        if (key.isEmpty()) return NoModelDetector()
        return try {
            Class.forName("com.kira.app.PorcupineDetector").getConstructor(android.content.Context::class.java, String::class.java).newInstance(ctx, key) as WakeWordDetector
        } catch (e: Exception) { NoModelDetector() }
    }
}

/** Ships WITHOUT a model on purpose: a custom "Hey Kira" model has to be trained first, so this never opens the microphone. */
class NoModelDetector : WakeWordDetector {
    override fun start(onWake: () -> Unit) = false
    override fun stop() {}
}

/**
 * Phase 6 skeleton: a foreground service of type "microphone" with the always-visible notification and Pause / Sleep buttons
 * that Android requires. It does not start at boot. With NoModelDetector it explains itself and stops.
 */
class MicService : Service() {
    private var detector: WakeWordDetector = NoModelDetector()
    private var cleared = false

    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "SLEEP") { Store(this).sleep = true; stopSelf(); return START_NOT_STICKY }
        if (intent?.action == "PAUSE") { detector.stop(); stopSelf(); return START_NOT_STICKY }
        Notifs.channels(this)
        val sleepIntent = PendingIntent.getService(this, 1, Intent(this, MicService::class.java).setAction("SLEEP"), PendingIntent.FLAG_IMMUTABLE)
        val pauseIntent = PendingIntent.getService(this, 2, Intent(this, MicService::class.java).setAction("PAUSE"), PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(this, Notifs.CH_SVC).setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("KIRA sun rahi hai")
            .setContentText("Wake word: Hey Kira").setOngoing(true)
            .addAction(Notification.Action.Builder(null, "Pause", pauseIntent).build())
            .addAction(Notification.Action.Builder(null, "Sleep", sleepIntent).build()).build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE) else startForeground(1, n)
        detector = WakeWordFactory.create(this)
        // Android 10+ stops a background service from opening a screen, so a detection shows a notification: tap it and speak.
        val running = detector.start { Notifs.show(this, "KIRA", "Haan Boss? Tap karke bolo.", Intent(this, MainActivity::class.java).putExtra("listen", true)) }
        if (!running) {
            Notifs.show(this, "KIRA", "Wake word set nahi hai (keyword file + AccessKey), isliye mic band hai. docs/WAKEWORD.md dekho. Tab tak Mic button ya widget use karo.")
            stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() { detector.stop(); super.onDestroy() }
}
