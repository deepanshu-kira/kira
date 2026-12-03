package com.kira.app

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.net.Uri
import android.provider.AlarmClock
import org.json.JSONObject
import java.net.URLEncoder

/**
 * Runs commands the Worker queued. Only official intents/APIs. dial / SMS / WhatsApp only OPEN the app with the text filled in:
 * Boss presses send himself. Android 10+ blocks apps from opening screens from the background, so when the app is not on screen
 * a notification is shown and the action runs when it is tapped.
 */
object PhoneActions {
    class Result(val ok: Boolean, val note: String)

    fun execute(ctx: Context, p: JSONObject): Result {
        return try {
            when (val action = p.optString("action")) {
                "torch" -> torch(ctx, p.optBoolean("on"))
                "wa_reply" -> WaStore.reply(ctx, p.optString("key"), p.optString("text"))
                "yt_upload" -> YtUpload.onQueued(ctx, p.optString("session"), p.optString("ref"), p.optString("title"))
                else -> {
                    val intent = intentFor(ctx, action, p) ?: return Result(false, "samajh nahi aaya: $action")
                    launch(ctx, intent, action)
                }
            }
        } catch (e: Exception) {
            Result(false, e.javaClass.simpleName)
        }
    }

    private fun intentFor(ctx: Context, action: String, p: JSONObject): Intent? = when (action) {
        "alarm" -> Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, p.optInt("hour")).putExtra(AlarmClock.EXTRA_MINUTES, p.optInt("minute"))
            .putExtra(AlarmClock.EXTRA_MESSAGE, p.optString("label", "KIRA")).putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        "timer" -> Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, p.optInt("seconds"))
            .putExtra(AlarmClock.EXTRA_MESSAGE, p.optString("label", "KIRA")).putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        "dial" -> Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + p.optString("number")))
        "sms" -> Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + p.optString("number"))).putExtra("sms_body", p.optString("text"))
        "wa_new" -> Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/" + p.optString("number") + "?text=" + URLEncoder.encode(p.optString("text"), "UTF-8")))
        "open_app" -> findApp(ctx, p.optString("name"))
        else -> null
    }

    private fun findApp(ctx: Context, name: String): Intent? {
        val pm = ctx.packageManager
        val q = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val hit = pm.queryIntentActivities(q, PackageManager.MATCH_ALL).firstOrNull { it.loadLabel(pm).toString().contains(name, ignoreCase = true) } ?: return null
        return pm.getLaunchIntentForPackage(hit.activityInfo.packageName)
    }

    private fun launch(ctx: Context, intent: Intent, action: String): Result {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (MainActivity.visible) { ctx.startActivity(intent); return Result(true, "chala diya") }
        Notifs.show(ctx, "KIRA: $action", "Chalane ke liye tap karo", intent)
        return Result(true, "notification bheji, tap karne par chalega")
    }

    private fun torch(ctx: Context, on: Boolean): Result {
        val cm = ctx.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        val id = cm.cameraIdList.firstOrNull { cm.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true }
            ?: return Result(false, "is phone mein torch nahi mili")
        cm.setTorchMode(id, on)
        return Result(true, "torch ${if (on) "on" else "off"}")
    }
}

/** Fetches queued commands from the Worker and runs them. Called when the app opens and when a push arrives. */
object OutboxSync {
    fun run(ctx: Context) {
        if (Store(ctx).token.isEmpty()) return
        bg {
            val r = Api.call(ctx, "GET", "/outbox")
            val items = r.json?.optJSONArray("items") ?: return@bg
            for (i in 0 until items.length()) {
                val it = items.getJSONObject(i)
                if (it.optString("kind") != "phone") continue
                val res = PhoneActions.execute(ctx, it.getJSONObject("payload"))
                Api.call(ctx, "POST", "/outbox/${it.getInt("id")}", JSONObject().put("ok", res.ok).put("note", res.note))
            }
        }
    }
}
