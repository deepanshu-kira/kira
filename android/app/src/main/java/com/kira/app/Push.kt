package com.kira.app

import android.content.Context
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject

object Push {
    /** Registers this phone's push token with the Worker. Does nothing (no crash) when google-services.json is missing. */
    fun register(ctx: Context) {
        if (Store(ctx).token.isEmpty()) return
        try {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { t -> send(ctx, t) }
        } catch (e: Exception) { /* Firebase not configured: the app still works by polling */ }
    }
    fun send(ctx: Context, token: String) { bg { Api.call(ctx, "POST", "/fcm", JSONObject().put("token", token)) } }
}

class KiraMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) { if (Store(this).token.isNotEmpty()) Push.send(this, token) }

    override fun onMessageReceived(m: RemoteMessage) {
        // Visible notifications are shown by the system. A data push of type "outbox" means: fetch and run queued phone commands.
        if (m.data["type"] == "outbox") OutboxSync.run(this)
    }
}
