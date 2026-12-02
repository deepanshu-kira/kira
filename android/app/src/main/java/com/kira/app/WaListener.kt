package com.kira.app

import android.app.Notification
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject

/** Phase 7 state shared between the listener and the UI. Lives in memory only; nothing about messages is written to disk. */
object WaStore {
    class Msg(val contact: String, val say: String, val key: String)

    private val actions = LinkedHashMap<String, Notification.Action>()
    val recent = ArrayList<Msg>()

    @Synchronized fun remember(key: String, action: Notification.Action?, m: Msg) {
        if (action != null) actions[key] = action
        while (actions.size > 20) actions.remove(actions.keys.first())
        recent.add(0, m)
        while (recent.size > 15) recent.removeAt(recent.size - 1)
    }

    @Synchronized fun forget(key: String) { actions.remove(key) }

    /** Reply through the notification's own reply action. Only works while that notification is still there. */
    @Synchronized fun reply(ctx: Context, key: String, text: String): PhoneActions.Result {
        val a = actions[key] ?: return PhoneActions.Result(false, "notification ab nahi hai, reply nahi ja sakta")
        val inputs = a.remoteInputs ?: return PhoneActions.Result(false, "is notification mein reply ka option nahi")
        val results = Bundle()
        for (ri in inputs) results.putCharSequence(ri.resultKey, text)
        val intent = Intent()
        RemoteInput.addResultsToIntent(inputs, intent, results)
        a.actionIntent.send(ctx, 0, intent)
        return PhoneActions.Result(true, "reply bhej diya")
    }
}

/** Reads WhatsApp notifications from contacts Boss allowed on the server (/wa allow). The user must switch this on in Settings > Notification access. */
class WaListener : NotificationListenerService() {
    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (sbn.packageName != "com.whatsapp" && sbn.packageName != "com.whatsapp.w4b") return
        val n = sbn.notification
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        val ex = n.extras
        if (ex.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION)) return // groups are not read
        val contact = ex.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: return
        val text = ex.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: return
        if (Store(this).token.isEmpty()) return
        val action = n.actions?.firstOrNull { !it.remoteInputs.isNullOrEmpty() }
        val key = sbn.key
        bg {
            val r = Api.call(this, "POST", "/wa/incoming", JSONObject().put("contact", contact).put("text", text))
            val say = r.json?.optString("say").orEmpty()
            if (r.json?.optBoolean("ignore") == true || say.isEmpty()) return@bg
            WaStore.remember(key, action, WaStore.Msg(contact, say, key))
            Notifs.show(this, "KIRA: WhatsApp", say, Intent(this, MainActivity::class.java), sensitive = true)
            if (MainActivity.visible && !Store(this).sleep) Speaker.get(this).say(say)
        }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification) { WaStore.forget(sbn.key) }
}
