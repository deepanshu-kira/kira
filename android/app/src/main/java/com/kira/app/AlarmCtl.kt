package com.kira.app

import android.app.Notification
import android.content.Context
import android.service.notification.StatusBarNotification
import java.util.concurrent.ConcurrentHashMap

/**
 * v5.9.1: switch off (or snooze) a ringing alarm / timer by voice. Official way only: the clock app's own notification has "Dismiss" and "Snooze"
 * buttons, and KIRA presses the same button through the notification access that is already used for WhatsApp (Settings > Notification access > KIRA).
 * Safety: only a notification that looks like a RINGING alarm is touched (full-screen / insistent alarm notification). The quiet "next alarm"
 * notification also has a Dismiss button, which would delete a future alarm, so it is never pressed.
 */
object AlarmCtl {
    enum class R { DONE, NONE, NO_ACCESS, NO_BUTTON }

    @Volatile var listener: WaListener? = null
    private val ringing = ConcurrentHashMap<String, Long>()

    /** True while an alarm / timer notification is on screen: the wake listener then expects a noisy room. */
    val active: Boolean get() = ringing.isNotEmpty()

    private val QUIET_CH = Regex("upcoming|next|snoozed|missed|bedtime|stopwatch|running")
    private val STOP = Regex("dismiss|stop|turn off|band|\u092C\u0902\u0926|\u0930\u094B\u0915|\u0939\u091F\u093E|\\bok\\b|\\bdone\\b|cancel")
    private val SNOOZE = Regex("snooze|snuz|\u0938\u094D\u0928\u0942\u091C")

    private fun clockLike(pkg: String) = pkg.contains("deskclock") || pkg.contains(".clock") || pkg.contains("alarm")

    fun looksRinging(sbn: StatusBarNotification, own: String): Boolean {
        if (sbn.packageName == own) return false
        val n = sbn.notification
        if (!(n.category == Notification.CATEGORY_ALARM || clockLike(sbn.packageName))) return false
        if (QUIET_CH.containsMatchIn((n.channelId ?: "").lowercase())) return false
        return n.fullScreenIntent != null || (n.flags and Notification.FLAG_INSISTENT) != 0
    }

    fun onPosted(sbn: StatusBarNotification, own: String) { if (looksRinging(sbn, own)) ringing[sbn.key] = System.currentTimeMillis() }
    fun onRemoved(sbn: StatusBarNotification) { ringing.remove(sbn.key) }

    /** Is something ringing right now? (Used so that a short "band karo" / "stop" means the alarm.) */
    fun isRinging(ctx: Context): Boolean {
        val l = listener ?: return false
        return try { (l.activeNotifications ?: emptyArray()).any { looksRinging(it, ctx.packageName) } } catch (_: Exception) { false }
    }

    private fun wants(title: CharSequence?, snooze: Boolean): Boolean {
        val s = (title ?: "").toString().lowercase()
        return if (snooze) SNOOZE.containsMatchIn(s) else STOP.containsMatchIn(s) && !SNOOZE.containsMatchIn(s)
    }

    /** Presses Dismiss (or Snooze) on the ringing alarm. */
    fun press(ctx: Context, snooze: Boolean): R {
        val l = listener ?: return R.NO_ACCESS
        val list = try { l.activeNotifications ?: emptyArray() } catch (_: Exception) { return R.NO_ACCESS }
        val cands = list.filter { looksRinging(it, ctx.packageName) }
        if (cands.isEmpty()) return R.NONE
        for (sbn in cands) {
            val a = sbn.notification.actions?.firstOrNull { wants(it.title, snooze) } ?: continue
            try { a.actionIntent.send(); return R.DONE } catch (_: Exception) { }
        }
        return R.NO_BUTTON
    }
}
