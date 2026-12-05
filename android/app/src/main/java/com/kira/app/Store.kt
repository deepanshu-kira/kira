package com.kira.app

import android.content.Context

/** Small settings store. The device token is revocable from the app (Settings > Devices) or Telegram (/revoke), so plain private prefs are acceptable here. */
class Store(ctx: Context) {
    private val p = ctx.applicationContext.getSharedPreferences("kira", Context.MODE_PRIVATE)
    var server: String
        get() = p.getString("server", DEFAULT_SERVER) ?: DEFAULT_SERVER
        set(v) { p.edit().putString("server", v.trim().trimEnd('/')).apply() }
    var token: String
        get() = p.getString("token", "") ?: ""
        set(v) { p.edit().putString("token", v).apply() }
    var voice: String
        get() = p.getString("voice", "") ?: ""
        set(v) { p.edit().putString("voice", v).apply() }
    var wakeKey: String
        get() = p.getString("wakeKey", "") ?: ""
        set(v) { p.edit().putString("wakeKey", v.trim()).apply() }
    /** 0.8 = stricter (fewer false wakes), 1.0 normal, 1.25 = easier to wake. */
    var wakeSens: Float
        get() = p.getFloat("wakeSens", 1.0f)
        set(v) { p.edit().putFloat("wakeSens", v).apply() }
    /** Which AI the server should answer as: "" (default), "friday", "jarvis" or "edith". Sent as X-Kira-Persona; the server ignores anything else. */
    var persona: String
        get() = (p.getString("persona", "") ?: "").takeIf { it in PERSONAS } ?: ""
        set(v) { p.edit().putString("persona", if (v in PERSONAS) v else "").apply() }
    /** Speech language for the mic. Default English (en-IN); the "hi" button / long-press on the mic changes it. */
    var lang: String
        get() = p.getString("lang", "en-IN") ?: "en-IN"
        set(v) { p.edit().putString("lang", v).apply() }
    /** Voice mode: ON = KIRA speaks her answers, OFF = answers only as text. */
    var voiceOn: Boolean
        get() = p.getBoolean("voiceOn", true)
        set(v) { p.edit().putBoolean("voiceOn", v).apply() }
    /** Fast voice: listen with the phone's offline speech pack and speak with the phone's own voice (no network round trip for the voice). */
    var fastVoice: Boolean
        get() = p.getBoolean("fastVoice", true)
        set(v) { p.edit().putBoolean("fastVoice", v).apply() }
    /** v5.8.1: ONE voice only. ON = KIRA is always spoken by the server voice (or its saved copy on the phone); when the server cannot make it she stays silent (text only) instead of switching to the phone's different voice. */
    var voiceLock: Boolean
        get() = p.getBoolean("voiceLock", false)
        set(v) { p.edit().putBoolean("voiceLock", v).apply() }
    /** v5.8.2: KIRA's own offline voice (a neural Hindi model stored on the phone). ON = every answer is spoken by it: no server, no token, same voice always. */
    var ownVoice: Boolean
        get() = p.getBoolean("ownVoice", false)
        set(v) { p.edit().putBoolean("ownVoice", v).apply() }
    /** Last link of a voice pack (.zip) that was downloaded. */
    var packUrl: String
        get() = p.getString("packUrl", "") ?: ""
        set(v) { p.edit().putString("packUrl", v.trim()).apply() }
    var sleep: Boolean
        get() = p.getBoolean("sleep", false)
        set(v) { p.edit().putBoolean("sleep", v).apply() }

    /** Plain key/value helpers (used for the YouTube upload hand-over). */
    fun get(key: String): String = p.getString(key, "") ?: ""
    fun put(key: String, value: String) { p.edit().putString(key, value).apply() }
    fun remove(key: String) { p.edit().remove(key).apply() }

    companion object {
        // Your own Worker URL. Change it on the pairing screen if it differs.
        val PERSONAS = listOf("", "friday", "jarvis", "edith")
        const val DEFAULT_SERVER = "https://kira.deepanshu-kira.workers.dev"
    }
}
