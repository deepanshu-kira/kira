package com.google.firebase.messaging
import com.google.android.gms.tasks.Task
class RemoteMessage { val data: Map<String, String> = emptyMap(); val notification: Any? = null }
class FirebaseMessaging private constructor() {
    val token: Task<String> get() = throw NotImplementedError()
    companion object { @JvmStatic fun getInstance(): FirebaseMessaging = FirebaseMessaging() }
}
abstract class FirebaseMessagingService : android.app.Service() {
    override fun onBind(i: android.content.Intent?): android.os.IBinder? = null
    open fun onMessageReceived(m: RemoteMessage) {}
    open fun onNewToken(token: String) {}
}
