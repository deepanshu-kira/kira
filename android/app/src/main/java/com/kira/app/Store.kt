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
        get() = p.getString("voicePick", "") ?: "" // v5.8.6: only a voice Boss picked himself ("" = best one automatically)
        set(v) { p.edit().putString("voicePick", v).apply() }
    /** v5.8.6: speed and pitch of the phone's own voice. 1.0 = the voice as it was made (most natural). */
    var ttsRate: Float
        get() = p.getFloat("ttsRate", 1.0f)
        set(v) { p.edit().putFloat("ttsRate", v).apply() }
    var ttsPitch: Float
        get() = p.getFloat("ttsPitch", 1.0f)
        set(v) { p.edit().putFloat("ttsPitch", v).apply() }
    var wakeKey: String
        get() = p.getString("wakeKey", "") ?: ""
        set(v) { p.edit().putString("wakeKey", v.trim()).apply() }
    /** 0.8 = stricter (fewer false wakes), 1.0 normal, 1.25 = easier to wake. */
    var wakeSens: Float
        get() {
            // v5.9.2: training used to switch Boss to "Easy" (1.25) on its own, which made her wake by herself. One time only, go back to Normal; he can pick again.
            if (!p.getBoolean("wakeSensMig592", false)) { p.edit().putBoolean("wakeSensMig592", true).apply(); if (p.getFloat("wakeSens", 1.0f) > 1.0f) p.edit().putFloat("wakeSens", 1.0f).apply() }
            return p.getFloat("wakeSens", 1.0f)
        }
        set(v) { p.edit().putBoolean("wakeSensMig592", true).putFloat("wakeSens", v).apply() }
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
    /**
     * v5.9: the voice picked for Hindi and for English (saved here; Voice lock then keeps KIRA on exactly this voice).
     * "" = automatic (how KIRA always chose). "gemini:Kore" / "chirp:Kore" = a server voice, "own" = KIRA's own offline model, "dev:<name>" = an installed phone voice.
     */
    var voiceHi: String
        get() = p.getString("voiceHi", "") ?: ""
        set(v) { p.edit().putString("voiceHi", v).apply() }
    var voiceEn: String
        get() = p.getString("voiceEn", "") ?: ""
        set(v) { p.edit().putString("voiceEn", v).apply() }
    /** v5.12: which Kokoro voice KIRA's own voice uses for Hindi / English sentences. "" = KIRA's pairing for the AI persona (see KokoroVoices). */
    var kokoroHi: String
        get() = p.getString("kokoroHi", "") ?: ""
        set(v) { p.edit().putString("kokoroHi", v).apply() }
    var kokoroEn: String
        get() = p.getString("kokoroEn", "") ?: ""
        set(v) { p.edit().putString("kokoroEn", v).apply() }
    /** v5.12: speaking speed of KIRA's own voice (1.0 = normal). */
    var ownSpeed: Float
        get() = p.getFloat("ownSpeed", 1.0f).coerceIn(0.8f, 1.3f)
        set(v) { p.edit().putFloat("ownSpeed", v.coerceIn(0.8f, 1.3f)).apply() }
    fun voiceFor(hindi: Boolean): String = if (hindi) voiceHi else voiceEn
    fun setVoiceFor(hindi: Boolean, id: String) { if (hindi) voiceHi = id else voiceEn = id }
    /** A voice that must come from the server or from KIRA's own model (so the answer is spoken sentence by sentence). */
    fun needsRemote(): Boolean = kindOf(voiceHi).let { it == "srv" || it == "own" } || kindOf(voiceEn).let { it == "srv" || it == "own" }
    fun hasDevPick(): Boolean = kindOf(voiceHi) == "dev" || kindOf(voiceEn) == "dev"
    /** Saved copies of a server voice are kept per picked voice, so changing the voice never replays an old one. */
    fun cacheTag(hindi: Boolean): String = if (kindOf(voiceFor(hindi)) == "srv") "|" + voiceFor(hindi) else ""
    /** Owner key of the fixed offline replies (they are made in the Hindi pick, in both spellings). */
    fun phraseOwner(): String = persona + cacheTag(true)
    /** Fixed replies are server-voice recordings: not used when Hindi is set to KIRA's own model or a phone voice. */
    fun phrasesAllowed(): Boolean = kindOf(voiceHi).let { it == "" || it == "srv" }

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
        /** "" (automatic), "srv" (Gemini / Chirp from the server), "own" (KIRA's offline model) or "dev" (a phone voice). */
        fun kindOf(id: String): String = when {
            id.startsWith("gemini:") || id.startsWith("chirp:") -> "srv"
            id == "own" -> "own"
            id.startsWith("dev:") -> "dev"
            else -> ""
        }
        const val DEFAULT_SERVER = "https://kira.deepanshu-kira.workers.dev"
    }
}
