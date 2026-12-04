package com.kira.app

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.Handler
import android.os.Looper

/**
 * Wakes the app when the internet comes back (even if the screen is closed) so entries written offline are saved without Boss opening KIRA.
 * Registered every time the app or the wake-word service starts; Android forgets it after a restart of the phone until one of those runs again.
 */
object NetWatch {
    fun register(ctx: Context) {
        try {
            val app = ctx.applicationContext
            val cm = app.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val req = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED).build()
            // The system adds the network to this intent, so it must be mutable on Android 12+. It names our own receiver, nobody else can answer it.
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val pi = PendingIntent.getBroadcast(app, 7, Intent(app, NetReceiver::class.java).setAction("com.kira.app.NET_UP"), flags)
            try { cm.unregisterNetworkCallback(pi) } catch (_: Exception) { }
            cm.registerNetworkCallback(req, pi)
        } catch (_: Exception) { } // best effort: the app also syncs every time it is opened
    }
}

/** Runs when the internet is back: saves the waiting offline entries and summarises meetings that were recorded offline. */
class NetReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val app = ctx.applicationContext
        if (Store(app).token.isEmpty()) return
        if (OfflineQueue.count(app) == 0 && PendingMeetings.count(app) == 0) return
        val pending = goAsync()
        // Both calls work on their own background threads; give them up to 25 seconds before Android may stop this receiver.
        OfflineQueue.sync(app) { msg -> Notifs.show(app, "KIRA", msg, Intent(app, MainActivity::class.java)) }
        PendingMeetings.upload(app) { msg -> Notifs.show(app, "KIRA: meeting summary", msg, Intent(app, MainActivity::class.java), sensitive = true) }
        Handler(Looper.getMainLooper()).postDelayed({ try { pending.finish() } catch (_: Exception) { } }, 25_000)
    }
}
