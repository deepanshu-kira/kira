package com.kira.app

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.provider.Settings
import android.view.KeyEvent
import org.json.JSONArray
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
                "media" -> mediaKey(ctx, p.optString("key"))
                "wa_reply" -> WaStore.reply(ctx, p.optString("key"), p.optString("text"))
                "yt_upload" -> YtUpload.onQueued(ctx, p.optString("session"), p.optString("ref"), p.optString("title"))
                else -> {
                    val intent = intentFor(ctx, action, p) ?: return Result(false, if (action == "open_app") "app nahi mili: ${p.optString("name")}" else "samajh nahi aaya: $action")
                    launch(ctx, intent, action)
                }
            }
        } catch (e: Exception) {
            Result(false, e.javaClass.simpleName)
        }
    }

    private fun intentFor(ctx: Context, action: String, p: JSONObject): Intent? = when (action) {
        "alarm" -> Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, p.optInt("hour")).putExtra(AlarmClock.EXTRA_MINUTES, p.optInt("minute"))
            .putExtra(AlarmClock.EXTRA_MESSAGE, p.optString("label", "KIRA")).putExtra(AlarmClock.EXTRA_SKIP_UI, true).also { i ->
                // days = Calendar.DAY_OF_WEEK numbers (1 Sunday ... 7 Saturday): a repeating alarm
                val d = p.optJSONArray("days")
                if (d != null && d.length() > 0) i.putIntegerArrayListExtra(AlarmClock.EXTRA_DAYS, ArrayList((0 until d.length()).map { d.getInt(it) }))
            }
        "settings_page" -> Intent(when (p.optString("page")) {
            "wifi" -> Settings.ACTION_WIFI_SETTINGS
            "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
            "airplane" -> Settings.ACTION_AIRPLANE_MODE_SETTINGS
            "location" -> Settings.ACTION_LOCATION_SOURCE_SETTINGS
            "display" -> Settings.ACTION_DISPLAY_SETTINGS
            "battery_saver" -> Settings.ACTION_BATTERY_SAVER_SETTINGS
            "hotspot" -> Settings.ACTION_WIRELESS_SETTINGS
            else -> Settings.ACTION_SETTINGS
        })
        "timer" -> Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, p.optInt("seconds"))
            .putExtra(AlarmClock.EXTRA_MESSAGE, p.optString("label", "KIRA")).putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        "dial" -> Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + p.optString("number")))
        "sms" -> Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + p.optString("number"))).putExtra("sms_body", p.optString("text"))
        "wa_new" -> Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/" + p.optString("number") + "?text=" + URLEncoder.encode(p.optString("text"), "UTF-8")))
        "open_app" -> appIntent(ctx, p.optString("name"))
        "maps" -> mapsIntent(ctx, p.optString("query"), p.optBoolean("navigate"))
        else -> null
    }

    // Names Boss may say (English or Hindi) -> package to open first.
    private val PKG = mapOf(
        "whatsapp" to "com.whatsapp", "youtube" to "com.google.android.youtube", "chrome" to "com.android.chrome", "gmail" to "com.google.android.gm",
        "instagram" to "com.instagram.android", "facebook" to "com.facebook.katana", "telegram" to "org.telegram.messenger", "spotify" to "com.spotify.music",
        "playstore" to "com.android.vending", "photos" to "com.google.android.apps.photos", "drive" to "com.google.android.apps.docs",
    )
    private val HINDI = mapOf(
        "व्हाट्सएप" to "whatsapp", "व्हाट्सऐप" to "whatsapp", "वाट्सएप" to "whatsapp", "वॉट्सऐप" to "whatsapp", "यूट्यूब" to "youtube", "क्रोम" to "chrome",
        "जीमेल" to "gmail", "इंस्टाग्राम" to "instagram", "फेसबुक" to "facebook", "टेलीग्राम" to "telegram", "कैमरा" to "camera", "मैप्स" to "maps", "मैप" to "maps",
        "सेटिंग" to "settings", "सेटिंग्स" to "settings", "कैलकुलेटर" to "calculator", "गैलरी" to "gallery", "फोटो" to "photos", "फोन" to "phone", "मैसेज" to "messages",
        "घड़ी" to "clock", "कॉन्टैक्ट" to "contacts", "प्ले स्टोर" to "playstore",
    )

    private fun canon(raw: String): String {
        val n = raw.trim().lowercase().replace(Regex("[^\\p{L}\\p{M}0-9 ]"), "").replace(Regex("\\s+"), " ")
        val h = HINDI[n] ?: HINDI[n.replace(" ", "")]
        val c = h ?: n.replace(" ", "")
        return if (c == "play store" || c == "playstore") "playstore" else if (c == "yt") "youtube" else if (c == "maps" || c == "googlemaps" || c == "googlemap") "maps" else c
    }

    private fun appIntent(ctx: Context, name: String): Intent? {
        val pm = ctx.packageManager
        val c = canon(name)
        when (c) {
            "camera" -> return Intent(android.provider.MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA)
            "settings" -> return Intent(android.provider.Settings.ACTION_SETTINGS)
            "phone", "dialer" -> return Intent(Intent.ACTION_DIAL)
            "maps" -> return mapsIntent(ctx, "", false)
            "messages", "sms" -> return Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_MESSAGING)
            "calculator" -> return Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_CALCULATOR)
            "gallery" -> return Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_GALLERY)
            "contacts" -> return Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_CONTACTS)
            "clock" -> return Intent(AlarmClock.ACTION_SHOW_ALARMS)
        }
        PKG[c]?.let { pk -> pm.getLaunchIntentForPackage(pk)?.let { return it } }
        // Otherwise match against the names of the installed apps: exact first, then "contains", then the shortest label that contains it.
        val q = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = pm.queryIntentActivities(q, PackageManager.MATCH_ALL).map { it.loadLabel(pm).toString().lowercase().replace(Regex("[^\\p{L}\\p{M}0-9]"), "") to it }
        val hit = apps.firstOrNull { it.first == c } ?: apps.filter { it.first.contains(c) || (c.length >= 4 && c.contains(it.first) && it.first.length >= 3) }.minByOrNull { it.first.length } ?: return null
        return pm.getLaunchIntentForPackage(hit.second.activityInfo.packageName)
    }

    private fun mapsIntent(ctx: Context, query: String, navigate: Boolean): Intent {
        val uri = when {
            query.isNotEmpty() && navigate -> "google.navigation:q=" + Uri.encode(query)
            query.isNotEmpty() -> "geo:0,0?q=" + Uri.encode(query)
            else -> Where.last(ctx)?.let { "geo:${it.latitude},${it.longitude}?q=${it.latitude},${it.longitude}" } ?: "geo:0,0?q="
        }
        val i = Intent(Intent.ACTION_VIEW, Uri.parse(uri))
        if (ctx.packageManager.getLaunchIntentForPackage("com.google.android.apps.maps") != null) i.setPackage("com.google.android.apps.maps")
        return i
    }

    private fun launch(ctx: Context, intent: Intent, action: String): Result {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (MainActivity.visible || android.provider.Settings.canDrawOverlays(ctx)) { ctx.startActivity(intent); return Result(true, "chala diya") } // overlay permission lets Android open it from the background
        Notifs.show(ctx, "KIRA: $action", "Chalane ke liye tap karo", intent)
        return Result(true, "notification bheji, tap karne par chalega")
    }

    /** Music keys reach whichever player is active. No permission needed. */
    private fun mediaKey(ctx: Context, key: String): Result {
        val code = when (key) {
            "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
            "previous" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
            "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
            "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
            else -> return Result(false, "key samajh nahi aaya: $key")
        }
        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
        return Result(true, "music $key")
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
