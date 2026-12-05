package com.kira.app

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Presses WhatsApp's Send button, and ONLY right after Boss approved a "WhatsApp bhejo" request in KIRA's chat (PhoneActions.waSend arms it for 25 seconds).
 * It reads nothing else: the service is limited to the WhatsApp packages in res/xml/kira_access.xml, never stores or sends what it sees, and does
 * nothing at all while it is not armed. Boss turns it ON himself in Settings > Accessibility > KIRA.
 */
class KiraAccess : AccessibilityService() {
    override fun onServiceConnected() { connected = true }
    override fun onUnbind(intent: android.content.Intent?): Boolean { connected = false; return super.onUnbind(intent) }
    override fun onInterrupt() {}

    override fun onAccessibilityEvent(e: AccessibilityEvent?) {
        if (e == null || !armed()) return
        val pkg = e.packageName?.toString() ?: return
        if (pkg != "com.whatsapp" && pkg != "com.whatsapp.w4b") return
        val root = rootInActiveWindow ?: return
        val btn = findSend(root, pkg) ?: return
        if (btn.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            disarm()
            Notifs.show(this, "KIRA", "WhatsApp message bhej diya.")
            performGlobalAction(GLOBAL_ACTION_BACK) // closes the chat screen so Boss lands back where he was
        }
    }

    private fun findSend(root: AccessibilityNodeInfo, pkg: String): AccessibilityNodeInfo? {
        root.findAccessibilityNodeInfosByViewId("$pkg:id/send").firstOrNull { it.isClickable }?.let { return it }
        return walk(root, listOf("send", "\u092d\u0947\u091c\u0947\u0902")) // Send / Hindi "bhejen"
    }

    private fun walk(n: AccessibilityNodeInfo, names: List<String>): AccessibilityNodeInfo? {
        val d = n.contentDescription?.toString()?.trim()?.lowercase()
        if (n.isClickable && d != null && d in names) return n
        for (i in 0 until n.childCount) { val c = n.getChild(i) ?: continue; walk(c, names)?.let { return it } }
        return null
    }

    companion object {
        @Volatile private var armedUntil = 0L
        @Volatile var connected = false
        fun arm() { armedUntil = System.currentTimeMillis() + 25_000 }
        fun disarm() { armedUntil = 0L }
        fun armed() = System.currentTimeMillis() < armedUntil

        /** True when KIRA is ticked in Settings > Accessibility. */
        fun enabled(ctx: Context): Boolean {
            val flat = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
            return flat.split(":").any { ComponentName.unflattenFromString(it)?.packageName == ctx.packageName }
        }
    }
}
