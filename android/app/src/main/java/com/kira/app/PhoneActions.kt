package com.kira.app

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.Manifest
import android.os.Build
import android.provider.Settings
import android.telephony.SmsManager
import android.view.KeyEvent
import org.json.JSONArray
import android.provider.AlarmClock
import org.json.JSONObject
import java.net.URLEncoder

/**
 * Runs commands the Worker queued. Only official intents/APIs. sms_send / call / wa_send are queued by the Worker only after Boss pressed Approve in the chat:
 * SMS goes out through SmsManager, a call through ACTION_CALL, WhatsApp through the accessibility service pressing Send.
 * Without the matching permission each one falls back to the old draft (the app opens with the text filled in and Boss presses send himself). Android 10+ blocks apps from opening screens from the background, so when the app is not on screen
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
                "sms_send" -> smsSend(ctx, p)
                "call" -> callNow(ctx, p)
                "wa_send" -> waSend(ctx, p)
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

    private fun granted(ctx: Context, perm: String) = ctx.checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED

    /** A number Boss gave, or the number of the contact he named (looked up on the phone, the address book never leaves it). */
    private fun target(ctx: Context, p: JSONObject): Pair<String, String>? {
        val num = p.optString("number")
        if (num.isNotEmpty()) return Pair(num, num)
        val name = p.optString("name")
        if (name.isEmpty() || !ContactLookup.granted(ctx)) return null
        val hit = ContactLookup.find(ctx, name) ?: return null
        return Pair(hit.number.replace(Regex("[\\s()-]"), ""), hit.name)
    }

    private fun needContacts(ctx: Context, p: JSONObject): Result? =
        if (p.optString("number").isEmpty() && !ContactLookup.granted(ctx)) Result(false, "naam se bhejne ke liye Contacts ki permission chahiye: App > Settings > 'SMS aur Call seedha karne ki permission'")
        else if (p.optString("number").isEmpty() && ContactLookup.find(ctx, p.optString("name")) == null) Result(false, "'${p.optString("name")}' naam ka contact nahi mila")
        else null

    @Suppress("DEPRECATION")
    private fun smsManager(ctx: Context): SmsManager = if (Build.VERSION.SDK_INT >= 31) ctx.getSystemService(SmsManager::class.java) else SmsManager.getDefault()

    private fun smsSend(ctx: Context, p: JSONObject): Result {
        needContacts(ctx, p)?.let { return it }
        val (number, label) = target(ctx, p) ?: return Result(false, "number nahi mila")
        val text = p.optString("text")
        if (!granted(ctx, Manifest.permission.SEND_SMS)) { // no permission: the old draft (Boss presses send)
            val r = launch(ctx, Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$number")).putExtra("sms_body", text), "sms")
            return Result(r.ok, "SMS ki permission nahi hai, isliye message app mein bhara hua khola ($label): send aap dabao. Settings se permission de do.")
        }
        val sms = smsManager(ctx)
        val parts = sms.divideMessage(text)
        if (parts.size > 1) sms.sendMultipartTextMessage(number, null, parts, null, null) else sms.sendTextMessage(number, null, text, null, null)
        return Result(true, "SMS bhej diya ($label)")
    }

    private fun callNow(ctx: Context, p: JSONObject): Result {
        needContacts(ctx, p)?.let { return it }
        val (number, label) = target(ctx, p) ?: return Result(false, "number nahi mila")
        if (!granted(ctx, Manifest.permission.CALL_PHONE)) {
            val r = launch(ctx, Intent(Intent.ACTION_DIAL, Uri.parse("tel:$number")), "dial")
            return Result(r.ok, "Call ki permission nahi hai, isliye dialer khola ($label): call aap dabao. Settings se permission de do.")
        }
        val r = launch(ctx, Intent(Intent.ACTION_CALL, Uri.parse("tel:$number")), "call")
        return Result(r.ok, if (r.ok) "call laga raha hoon ($label)" else r.note)
    }

    /** WhatsApp wants digits with country code. A 10-digit Indian number from Contacts gets 91 in front. */
    private fun waDigits(n: String): String {
        val d = n.filter { it.isDigit() }.trimStart('0')
        return if (d.length == 10) "91$d" else d
    }

    private fun waSend(ctx: Context, p: JSONObject): Result {
        needContacts(ctx, p)?.let { return it }
        val (number, label) = target(ctx, p) ?: return Result(false, "number nahi mila")
        val text = p.optString("text")
        val i = Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/" + waDigits(number) + "?text=" + URLEncoder.encode(text, "UTF-8")))
        val armed = KiraAccess.enabled(ctx)
        if (armed) KiraAccess.arm() // the accessibility service presses WhatsApp's Send button for the next 25 seconds, once
        val r = launch(ctx, i, "wa_new")
        if (!r.ok) { KiraAccess.disarm(); return r }
        return Result(true, if (armed) "WhatsApp khola, message bheja ja raha hai ($label)" else "WhatsApp khola ($label): Accessibility ON nahi hai, send aap dabao. Settings > 'WhatsApp seedha bhejna' se ON kar lo.")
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
        "wa_new" -> Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/" + waDigits(p.optString("number")) + "?text=" + URLEncoder.encode(p.optString("text"), "UTF-8")))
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
        MediaCtl.forget() // an explicit command: KIRA must not restart or stop music on her own afterwards
        MediaCtl.send(ctx, code)
        if (key == "pause") MediaCtl.takeFocus(ctx) // players that ignore the pause key stop when they lose audio focus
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
