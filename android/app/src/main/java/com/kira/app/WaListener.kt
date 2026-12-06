package com.kira.app

import android.app.Notification
import android.app.RemoteInput
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** State shared between the listener and the UI. Lives in memory only; nothing about messages is written to disk. */
object WaStore {
    class Msg(val contact: String, val say: String, val key: String)

    private val actions = LinkedHashMap<String, Notification.Action>()
    val recent = ArrayList<Msg>()
    private val seen = LinkedHashMap<String, Long>()
    private val hinted = HashSet<String>()

    // Diagnostics: shown in the WhatsApp popup so "kuch nahi padh raha" always has a visible reason.
    @Volatile var connected = false
    @Volatile var lastSeenAt = 0L
    @Volatile var lastNote = ""

    fun note(text: String) { lastNote = text }

    @Synchronized fun remember(key: String, action: Notification.Action?, m: Msg) {
        if (action != null) actions[key] = action
        while (actions.size > 20) actions.remove(actions.keys.first())
        recent.add(0, m)
        while (recent.size > 15) recent.removeAt(recent.size - 1)
    }

    @Synchronized fun forget(key: String) { actions.remove(key) }

    /** WhatsApp re-posts the same notification (read receipts, link previews). Returns true if this exact message was already handled. */
    @Synchronized fun duplicate(id: String): Boolean {
        val now = System.currentTimeMillis()
        val last = seen[id]
        seen[id] = now
        while (seen.size > 60) seen.remove(seen.keys.first())
        return last != null && now - last < 8_000
    }

    /** Tell the user once per contact (until the app restarts) why a message was not read. */
    @Synchronized fun firstHint(name: String): Boolean = hinted.add(name.lowercase())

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

    // ---- setup checks

    /** True when KIRA is ticked in Settings > Notification access. */
    fun enabled(ctx: Context): Boolean {
        val flat = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners") ?: return false
        return flat.split(":").any { ComponentName.unflattenFromString(it)?.packageName == ctx.packageName }
    }

    /** Switched on in Settings but Android has not (re)connected the service, which happens after an install, update or battery kill. Ask it to reconnect. */
    fun ensureBound(ctx: Context) {
        if (!enabled(ctx) || connected) return
        try { NotificationListenerService.requestRebind(ComponentName(ctx, WaListener::class.java)) } catch (_: Exception) { }
    }

    /** Plain-language status for the popup. */
    fun status(ctx: Context): String {
        val fmt = SimpleDateFormat("hh:mm a", Locale.getDefault())
        val lines = ArrayList<String>()
        lines.add(when {
            !enabled(ctx) -> "1) Notification access: BAND. Neeche wale button se KIRA ko ON karo."
            connected -> "1) Notification access: ON aur chal raha hai."
            else -> "1) Notification access: ON hai par service connect nahi hui. App band karke dobara kholo, ya neeche Battery wala button dabao."
        })
        lines.add(if (lastSeenAt == 0L) "2) WhatsApp ki koi notification abhi tak nahi dikhi." else "2) Aakhri WhatsApp notification: ${fmt.format(Date(lastSeenAt))}.")
        if (lastNote.isNotEmpty()) lines.add("3) Aakhri natija: $lastNote")
        if (Store(ctx).token.isEmpty()) lines.add("4) App pair nahi hai. Settings > Phone jodo.")
        return lines.joinToString("\n")
    }
}

/**
 * Reads WhatsApp notifications from contacts Boss allowed on the server (/wa allow). The user must switch this on in Settings > Notification access.
 * Reads the newest line of the chat from the notification's message list (not just the one-line preview), so multi-message chats work.
 */
class WaListener : NotificationListenerService() {
    private val noise = Regex("^(\\d+\\s+(new\\s+)?messages?(\\s+from\\s+\\d+\\s+chats?)?|checking for new messages\\.*|whatsapp web is currently active|backup in progress.*|.*is currently active)$", RegexOption.IGNORE_CASE)

    override fun onListenerConnected() { WaStore.connected = true; AlarmCtl.listener = this; WaStore.note("Listener connected") }

    override fun onListenerDisconnected() {
        WaStore.connected = false
        if (AlarmCtl.listener === this) AlarmCtl.listener = null
        try { requestRebind(ComponentName(this, WaListener::class.java)) } catch (_: Exception) { }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        try { AlarmCtl.onPosted(sbn, packageName) } catch (_: Exception) { }
        if (sbn.packageName != "com.whatsapp" && sbn.packageName != "com.whatsapp.w4b") return
        WaStore.lastSeenAt = System.currentTimeMillis()
        try { handle(sbn) } catch (e: Exception) { WaStore.note("Padhte waqt error: ${e.javaClass.simpleName}") }
    }

    @Suppress("DEPRECATION")
    private fun handle(sbn: StatusBarNotification) {
        val n = sbn.notification
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) { WaStore.note("Group summary chhod di"); return }
        val ex = n.extras

        var title = ex.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val convo = ex.getCharSequence("android.conversationTitle")?.toString().orEmpty()
        val isGroup = ex.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION) || convo.isNotEmpty() || title.contains(" @ ")
        if (isGroup) { WaStore.note("Group ka message chhod diya (groups nahi padhti)"); return }

        // Newest line: MessagingStyle list first, then the one-line preview, then the expanded text.
        var text = ""
        var stamp = 0L
        val list = ex.getParcelableArray(Notification.EXTRA_MESSAGES)
        val last = list?.lastOrNull() as? Bundle
        if (last != null) { text = last.getCharSequence("text")?.toString().orEmpty(); stamp = last.getLong("time") }
        if (text.isBlank()) text = ex.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
        if (text.isBlank()) text = ex.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString().orEmpty()
        if (text.isBlank()) text = ex.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.lastOrNull()?.toString().orEmpty()
        text = text.trim()
        title = title.replace(Regex("\\s*\\(\\d+\\s*(new\\s*)?messages?\\)\\s*$", RegexOption.IGNORE_CASE), "").trim()

        if (title.isEmpty() || text.isEmpty()) { WaStore.note("Notification mein naam ya text khali tha (WhatsApp mein 'Show content' / preview band to nahi?)"); return }
        if (title.equals("WhatsApp", true) || noise.matches(text)) { WaStore.note("WhatsApp ki system notification chhod di"); return }
        if (Store(this).token.isEmpty()) { WaStore.note("App pair nahi hai"); return }
        if (WaStore.duplicate("${sbn.key}|$stamp|${text.hashCode()}")) return

        val action = n.actions?.firstOrNull { !it.remoteInputs.isNullOrEmpty() }
        val key = sbn.key
        bg {
            val r = Api.call(this, "POST", "/wa/incoming", JSONObject().put("contact", title).put("text", text))
            val j = r.json
            if (r.code == 0) { WaStore.note("Server tak nahi pahunch paya (internet / server URL?)"); return@bg }
            if (r.code == 401) { WaStore.note("Pairing hat gayi, dobara pair karo"); return@bg }
            if (!r.ok) { WaStore.note("Server ne error diya (${r.code})"); return@bg }
            if (j != null && j.optBoolean("ignore")) {
                if (j.optString("reason") == "not_allowed") {
                    val name = j.optString("name").ifEmpty { title }
                    WaStore.note("'$name' allowed list mein nahi hai. KIRA Settings > WhatsApp: allowed contact jodo mein '$name' likho")
                    if (WaStore.firstHint(name)) Notifs.show(this, "KIRA: WhatsApp", "'$name' ka message aaya par allowed nahi. KIRA Settings > WhatsApp: allowed contact jodo mein '$name' likho", Intent(this, MainActivity::class.java), sensitive = true)
                } else WaStore.note("Khali message chhod diya")
                return@bg
            }
            val say = j?.optString("say").orEmpty()
            if (say.isEmpty()) { WaStore.note("Server ne padhne ko kuch nahi diya"); return@bg }
            WaStore.note("'$title' ka message padha")
            WaStore.remember(key, action, WaStore.Msg(title, say, key))
            Notifs.show(this, "KIRA: WhatsApp", say, Intent(this, MainActivity::class.java), sensitive = true)
            if (MainActivity.visible && !Store(this).sleep) Speaker.get(this).say(say)
        }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification) { AlarmCtl.onRemoved(sbn); WaStore.forget(sbn.key) }
}
