package com.kira.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent

object Notifs {
    const val CH = "kira_main"
    const val CH_SVC = "kira_service"
    private var nextId = 100

    fun channels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH, "KIRA", NotificationManager.IMPORTANCE_HIGH))
        nm.createNotificationChannel(NotificationChannel(CH_SVC, "KIRA background", NotificationManager.IMPORTANCE_LOW))
    }

    /** A visible notification, optionally with a tap action. */
    fun show(ctx: Context, title: String, text: String, tap: Intent? = null, sensitive: Boolean = false) {
        channels(ctx)
        val b = Notification.Builder(ctx, CH).setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle(title)
            .setContentText(text).setStyle(Notification.BigTextStyle().bigText(text)).setAutoCancel(true)
        if (sensitive) { // lock screen shows only a generic line; the text appears after unlock
            b.setVisibility(Notification.VISIBILITY_PRIVATE)
            b.setPublicVersion(Notification.Builder(ctx, CH).setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("KIRA").setContentText("Naya sandesh. Unlock karke dekhiye.").build())
        }
        if (tap != null) {
            tap.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            b.setContentIntent(PendingIntent.getActivity(ctx, nextId, tap, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        }
        ctx.getSystemService(NotificationManager::class.java).notify(nextId++, b.build())
    }

    private const val ONGOING = 7

    /** Persistent indicator, used while a meeting is being recorded. */
    fun ongoing(ctx: Context, text: String) {
        channels(ctx)
        val n = Notification.Builder(ctx, CH_SVC).setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("KIRA").setContentText(text).setOngoing(true).build()
        ctx.getSystemService(NotificationManager::class.java).notify(ONGOING, n)
    }
    fun clearOngoing(ctx: Context) { ctx.getSystemService(NotificationManager::class.java).cancel(ONGOING) }
}
