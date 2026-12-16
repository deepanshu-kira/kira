package com.kira.app

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.BatteryManager
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZonedDateTime
import java.time.temporal.ChronoUnit
import kotlin.math.roundToInt
import kotlin.random.Random

/** `say` is what the screen shows (in the script Boss used), `spoken` is what the voice reads (Hindi in Devanagari, which every Hindi voice reads well). */
class OReply(val say: String, val spoken: String = say)

/**
 * The offline brain. Understands Hindi / Hinglish / English commands with plain code (no AI, no internet) and acts on the phone.
 *
 *  tryLocal()  - called first for every command. Does what the phone can do by itself (alarm, timer, torch, apps, calls, maths ...).
 *                Things that are better done by the server when there is internet (reminders, notes, mail ...) return null while online.
 *  fallback()  - called when there is no internet (or the server did not answer): reminders as phone alarms, entries saved for later,
 *                cached lists read out, and a clear sentence for what really needs the internet.
 *
 * Android 10+ does not let an app switch WiFi / Bluetooth / location on or off by itself, so those open the right settings page instead.
 * Nothing here sends a message or makes a call: the dialer / message app only opens with the number (and text) filled in, Boss presses the button himself.
 */
object OfflineBrain {
    /** The clock. Only the self-test replaces it, to pin "now". */
    @Volatile var nowProvider: () -> ZonedDateTime = { ZonedDateTime.now() }

    private val I = RegexOption.IGNORE_CASE
    private val DIG = Regex("^\\d+$")
    private val DIG3 = Regex("^\\d{1,3}$")
    private val DEC = Regex("^\\d+\\.\\d+$")

    // ------------------------------------------------------------------ words (all compared as spelling-independent skeletons)
    private val K_ALARM = OText.k("alarm", "alaram", "alarum", "अलार्म", "अलारम")
    private val K_WAKE = OText.k("jagao", "jagana", "jaga", "jagado", "uthao", "uthana", "utha", "जगाओ", "जगा", "उठाओ", "उठा")
    private val K_TIMER = OText.k("timer", "taimar", "टाइमर", "टायमर", "countdown")
    private val K_REMIND = OText.k("reminder", "remind", "रिमाइंडर")
    private val K_YAAD = OText.k("yaad", "याद")
    private val K_DILA = OText.k("dila", "dilana", "dilao", "dilado", "dilaye", "dilaiye", "दिला", "दिलाना", "दिलाओ", "दिलादो")
    private val K_SHOW = OText.k("dikhao", "dikha", "batao", "show", "list", "kholo", "khol", "open", "दिखाओ", "बताओ", "खोलो", "खोल")
    private val K_CANCEL = OText.k("band", "cancel", "hatao", "hata", "delete", "off", "बंद", "हटाओ", "रद्द")
    private val K_TORCH = OText.k("torch", "tourch", "टॉर्च", "टार्च", "टोर्च")
    private val K_ON = OText.k("on", "chalu", "jala", "jalao", "jalado", "jalana", "start", "shuru", "चालू", "चालु", "जला", "जलाओ", "शुरू")
    private val K_OFF = OText.k("off", "band", "bujha", "bujhao", "bujhado", "stop", "बंद", "बुझा", "बुझाओ", "बन्द")
    private val K_VOL = OText.k("volume", "vol", "वॉल्यूम", "वॉलूम", "awaz", "awaaz", "आवाज़", "आवाज")
    private val K_UP = OText.k("badhao", "badha", "badhana", "tez", "increase", "up", "zyada", "loud", "बढ़ाओ", "बढ़ा", "तेज़", "तेज", "ज़्यादा", "ज्यादा")
    private val K_DOWN = OText.k("kam", "ghatao", "ghata", "dheere", "dhima", "decrease", "down", "low", "कम", "घटाओ", "धीरे", "धीमा")
    private val K_MUTE = OText.k("mute", "म्यूट")
    private val K_FULL = OText.k("full", "max", "maximum", "फुल", "मैक्स")
    private val K_SILENT = OText.k("silent", "vibrate", "vibration", "mute", "साइलेंट", "वाइब्रेट")
    private val K_UNMUTE = OText.k("unmute", "hatao", "hata", "khatam", "हटाओ")
    private val K_RINGER = OText.k("ringer", "रिंगर")
    private val K_NORMAL = OText.k("normal", "नॉर्मल")
    private val K_MODE = OText.k("mode", "मोड")
    private val K_WIFI = OText.k("wifi", "वाईफाई", "वाइफाई", "वायफाय", "वाईफ़ाई")
    private val K_BT = OText.k("bluetooth", "ब्लूटूथ", "बलूटूथ", "bluetuth")
    private val K_AIR = OText.k("airplane", "aeroplane", "flight", "हवाई")
    private val K_LOC = OText.k("location", "gps", "लोकेशन", "जीपीएस")
    private val K_MY = OText.k("meri", "mera", "my", "kahan", "kaha", "where", "मेरी", "कहाँ", "कहां")
    private val K_WHERE = OText.k("kahan", "kaha", "where", "कहाँ", "कहां")
    private val K_ME = OText.k("main", "mai", "i", "मैं")
    private val K_BRIGHT = OText.k("brightness", "ब्राइटनेस", "chamak")
    private val K_SAVER = OText.k("saver", "सेवर", "सेवर")
    private val K_HOT = OText.k("hotspot", "हॉटस्पॉट")
    private val K_SET = OText.k("setting", "settings", "सेटिंग", "सेटिंग्स")
    private val K_BATT = OText.k("battery", "बैटरी", "batri", "betri")
    private val K_KITNE = OText.k("kitne", "kitna", "कितने", "कितना")
    private val K_BAJE = OText.k("baje", "bajey", "बजे")
    private val K_TIME = OText.k("time", "taim", "टाइम", "samay", "समय", "waqt", "वक्त")
    private val K_Q = OText.k("kya", "what", "whats", "batao", "bata", "tell", "kitna", "kitne", "kitni", "how", "much", "क्या", "बताओ", "बता", "कितना", "कितने", "कितनी", "current", "abhi", "अभी")
    private val K_DATE = OText.k("date", "tarikh", "tareekh", "taareekh", "तारीख", "तारिख")
    private val K_WHICH = OText.k("kaun", "kaunsa", "which", "कौन", "कौनसा")
    private val K_DAYW = OText.k("din", "day", "दिन")
    private val K_TODAY = OText.k("aaj", "today", "आज", "abhi", "अभी")
    private val K_OFFLINE = OText.k("offline", "ऑफलाइन", "ऑफ़लाइन")
    private val K_HELP = OText.k("help", "madad", "मदद", "capabilities")
    private val K_CAN = OText.k("sakti", "sakte", "sakta", "सकती", "सकते", "सकता")
    private val K_COIN = OText.k("sikka", "coin", "सिक्का", "toss", "टॉस")
    private val K_TOSS = OText.k("uchhalo", "uchalo", "flip", "toss", "उछालो", "उछाल", "karo", "kar", "करो")
    private val K_DICE = OText.k("dice", "pasa", "paasa", "पासा", "ludo")
    private val K_ROLL = OText.k("roll", "fenko", "phenko", "फेंको", "dalo", "डालो", "karo", "करो")
    private val K_THANKS = OText.k("thanks", "thank", "thankyou", "shukriya", "dhanyavad", "धन्यवाद", "शुक्रिया")
    private val K_HELLO = OText.k("namaste", "hello", "hi", "hey", "नमस्ते", "हेलो")
    private val K_EMI = OText.k("emi", "ईएमआई")
    private val K_SIP = OText.k("sip", "एसआईपी")
    private val K_GST = OText.k("gst", "जीएसटी")
    private val K_BMI = OText.k("bmi", "बीएमआई")
    private val K_REMOVE = OText.k("remove", "nikalo", "nikal", "nikalna", "inclusive", "included", "hatao", "निकालो", "हटाओ")
    private val K_GLASS = OText.k("glass", "glasses", "gilas", "गिलास")
    private val K_WATER = OText.k("paani", "pani", "water", "पानी")
    private val K_DRANK = OText.k("piya", "pi", "liya", "pee", "drank", "drink", "पिया", "पी", "लिया")
    private val K_WEIGHT = OText.k("weight", "vajan", "vajn", "wazan", "वजन", "वज़न")
    private val K_TASK = OText.k("task", "tasks", "todo", "todos", "टास्क", "kaam", "काम")
    private val K_REMS = OText.k("reminder", "reminders", "रिमाइंडर")
    private val K_PLAN = OText.k("plan", "प्लान")
    private val K_SPEND = OText.k("kharcha", "kharch", "kharche", "spent", "spend", "spending", "expense", "expenses", "खर्चा", "खर्च")
    private val K_HABIT = OText.k("habit", "habits", "aadat", "आदत")
    private val K_LIST = OText.k("list", "sab", "saare", "सब", "सारे")
    private val K_TOTAL = OText.k("total", "kul", "कुल")
    // music keys
    private val K_SONG = OText.k("gaana", "gana", "gaane", "song", "songs", "music", "म्यूजिक", "गाना", "गाने", "संगीत")
    private val K_SOLO = OText.k("pause", "play", "next", "previous", "prev", "agla", "agli", "pichla", "pichhla", "skip", "resume", "पॉज़", "अगला", "पिछला")
    private val K_M_PAUSE = OText.k("pause", "roko", "rok", "ruko", "band", "bandh", "stop", "off", "रोको", "रोक", "रुको", "बंद", "बन्द", "पॉज़", "ऑफ")
    private val K_M_PLAY = OText.k("play", "chalao", "chala", "chalu", "shuru", "resume", "bajao", "baja", "on", "start", "चलाओ", "चला", "चालू", "शुरू", "बजाओ", "बजा", "ऑन")
    // v5.9.1: words that may stand around a music command ("gaana band kar do yaar"); anything else after "play" means a song name for the server
    private val K_M_FILL = OText.k("karo", "kar", "do", "de", "dena", "dijiye", "kijiye", "kardo", "please", "pls", "zara", "ek", "abhi", "ab", "ko", "ka", "ki", "ke", "ye", "yeh",
        "wala", "wali", "hai", "na", "mat", "jaldi", "bhai", "yaar", "yar", "boss", "sir", "kira", "the", "a", "my", "this", "now", "it", "phir", "se", "dobara", "wapas", "wapis",
        "करो", "कर", "दो", "दे", "प्लीज़", "यार", "भाई", "अब", "अभी", "फिर")
    // v5.9.1: stop / snooze a RINGING alarm or timer
    private val K_A_STOP = OText.k("band", "bandh", "stop", "off", "dismiss", "roko", "rok", "ruko", "hatao", "hata", "chup", "shant", "shaant", "बंद", "बन्द", "रोको", "रोक", "रुको", "हटाओ", "चुप", "शांत", "ऑफ")
    private val K_A_SNOOZE = OText.k("snooze", "snuz", "स्नूज़", "स्नूज")
    private val K_M_NEXT = OText.k("next", "agla", "agli", "skip", "अगला", "अगली")
    private val K_M_PREV = OText.k("previous", "prev", "pichla", "pichhla", "पिछला", "पिछली")
    private val K_LABELSTOP = OText.k(
        "kal", "aaj", "parso", "subah", "shaam", "raat", "dopahar", "baje", "baad", "mein", "me", "ko", "ka", "ki", "ke", "ek", "ye", "ya", "mujhe", "mere", "meri", "mera",
        "laga", "lagao", "lagado", "do", "de", "dena", "karo", "kar", "kardo", "set", "please", "pls", "zara", "for", "at", "in", "to", "the", "a", "an", "liye", "yaad",
        "dilana", "dilao", "dila", "dilado", "tomorrow", "today", "tonight", "morning", "evening", "night", "afternoon", "am", "pm", "roz", "daily", "every", "har",
        "everyday", "weekdays", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "somvar", "mangalvar", "budhvar", "guruvar", "shukravar",
        "shanivar", "ravivar", "se", "tak", "hai", "hain", "bhi", "wala", "wali", "baar", "सुबह", "शाम", "रात", "दोपहर", "बजे", "बाद", "में", "को", "का", "की", "के", "मुझे",
        "मेरे", "लगा", "लगाओ", "दो", "दे", "करो", "कर", "आज", "कल", "परसों", "याद", "दिलाना", "दिलाओ", "रोज़", "रोज", "हर",
    )
    private val K_CALCSTOP = OText.k(
        "kitna", "kitne", "kitni", "kya", "hai", "hota", "hoga", "hue", "hua", "batao", "bata", "bol", "do", "de", "calculate", "calculator", "solve", "equals", "equal", "is",
        "what", "whats", "the", "hisaab", "hisab", "answer", "result", "nikalo", "nikal", "karo", "kar", "mujhe", "please", "by", "ka", "ki", "ke", "ko", "se", "tak",
        "क्या", "कितना", "कितने", "होता", "होगा", "बताओ", "हिसाब", "निकालो", "करो", "है",
    )

    private val OPW: Map<String, String> = buildMap {
        for (w in listOf("plus", "jod", "jodo", "jodna", "jama", "add", "aur", "प्लस", "जमा", "जोड़", "जोड़ो", "जोड़ना")) put(OText.skel(w), "+")
        for (w in listOf("minus", "ghata", "ghatao", "ghatana", "subtract", "माइनस", "घटा", "घटाओ")) put(OText.skel(w), "-")
        for (w in listOf("times", "multiply", "multiplied", "guna", "gunaa", "into", "x", "गुणा", "मल्टीप्लाई")) put(OText.skel(w), "*")
        for (w in listOf("divide", "divided", "bhaag", "bhag", "baanto", "भाग", "डिवाइड", "डिवाइडेड")) put(OText.skel(w), "/")
        put(OText.skel("percent"), "%")
    }

    private val MULT: Map<String, Double> = buildMap {
        for (w in listOf("lakh", "lac", "lacs", "lakhs", "लाख")) put(OText.skel(w), 1e5)
        for (w in listOf("crore", "crores", "cr", "करोड़", "करोड")) put(OText.skel(w), 1e7)
        for (w in listOf("hazar", "hazaar", "hajar", "thousand", "k", "हज़ार", "हजार")) put(OText.skel(w), 1e3)
        for (w in listOf("million")) put(OText.skel(w), 1e6)
        for (w in listOf("sau", "hundred", "सौ")) put(OText.skel(w), 100.0)
    }
    /** Units that follow a number in money / body questions. */
    private val UQ: Map<String, String> = buildMap {
        for (w in listOf("percent", "pct", "प्रतिशत", "परसेंट", "फीसदी")) put(OText.skel(w), "percent")
        for (w in listOf("saal", "sal", "year", "years", "yr", "yrs", "varsh", "साल", "वर्ष")) put(OText.skel(w), "year")
        for (w in listOf("mahine", "mahina", "month", "months", "mahino", "महीने", "महीना")) put(OText.skel(w), "month")
        for (w in listOf("kg", "kgs", "kilo", "kilogram", "किलो", "किलोग्राम", "केजी")) put(OText.skel(w), "kg")
        for (w in listOf("cm", "centimeter", "centimetre", "सेमी", "सेंटीमीटर")) put(OText.skel(w), "cm")
        for (w in listOf("ft", "feet", "foot", "फुट", "फीट")) put(OText.skel(w), "ft")
        for (w in listOf("inch", "inches", "इंच")) put(OText.skel(w), "inch")
    }

    private fun has(t: List<OText.Tok>, set: Set<String>) = t.any { it.s in set }
    private fun say(dev: Boolean, roman: String, hindi: String) = OReply(if (dev) hindi else roman, hindi)

    // ------------------------------------------------------------------ entry points
    private val WAKE = Regex("^(?:(?:hey|hay|hei|hello|hallo|helo|hi|oye|arre|ok|okay|suno|sunna|हे|हेलो|हैलो|सुनो)\\s+)*(?:kira|keera|kiraa|kirah|kyra|keira|kiera|kiara|kiyara|kyara|कियारा|किरा|कीरा|किआरा)(?=[\\s,.:!?-]|$)[\\s,.:!-]*", I)

    /** Removes the wake word ("Hey Kira, ...") and end punctuation; normalises "wi-fi" and "flash light". */
    private val WIFI = Regex("wi[- ]?fi", I)
    private val FLASHLIGHT = Regex("flash ?light", I)
    private fun clean(raw: String): String {
        var s = raw.trim()
        s = WAKE.replace(s, "")
        s = s.replace(WIFI, "wifi").replace(FLASHLIGHT, "torch")
        return s.trim().trimEnd('.', '!', '?', '।', ',').trim()
    }

    /** Phone-only things, first, for every command. `online` decides whether reminders are left to the server. */
    fun tryLocal(ctx: Context, raw: String, online: Boolean): OReply? = route(ctx, raw, online)

    /** No internet (or the server did not answer): do whatever is still possible, otherwise say clearly what needs the internet. */
    fun fallback(ctx: Context, raw: String, serverSlow: Boolean = false): OReply {
        route(ctx, raw, false)?.let { return it }
        val s = clean(raw)
        val dev = OText.hasDevanagari(raw)
        val t = OText.tokens(s)
        quick(ctx, s, t, dev)?.let { return it }
        cached(ctx, t, dev)?.let { return it }
        val pend = OfflineQueue.count(ctx)
        val tail = if (pend > 0) " ($pend entry sync ke liye ruki hain.)" else ""
        // v5.8: the internet IS there, only the server / AI was slow or busy (limits). Saying "no internet" made Boss check his WiFi for nothing.
        if (serverSlow) return say(dev,
            "Boss, internet chal raha hai par server ya AI abhi busy hai (shayad free limit). 1-2 minute baad dobara bolo. Tab tak seedhe kaam chalenge: 'kharcha 200 chai', 'mere tasks', 'kitne baje hain'.$tail",
            "बॉस, इंटरनेट चल रहा है पर सर्वर या AI अभी व्यस्त है। एक दो मिनट बाद दोबारा बोलना।")
        return say(dev,
            "Boss, ye kaam internet ke bina nahi ho sakta (AI jawab, mail, portfolio, search, WhatsApp, Live voice). Net aate hi dobara bolo. 'offline kya kar sakti ho' bolo to list sunati hoon.$tail",
            "बॉस, ये काम इंटरनेट के बिना नहीं हो सकता। नेट आते ही दोबारा बोलना। ऑफलाइन मैं क्या कर सकती हूँ, ये पूछ सकते हो।")
    }

    private fun route(ctx: Context, raw: String, online: Boolean): OReply? {
        val s = clean(raw)
        val dev = OText.hasDevanagari(raw)
        if (s.isEmpty()) return say(dev, "Haan Boss, boliye.", "हाँ बॉस, बोलिए।")
        val t = OText.tokens(s)
        if (t.isEmpty()) return null
        val now = nowProvider()
        return helpRoute(t, dev, online)
            ?: alarmStopRoute(ctx, t, dev)
            ?: timeRoute(ctx, t, now, dev, online)
            ?: torchRoute(ctx, t, dev)
            ?: volumeRoute(ctx, t, dev)
            ?: ringerRoute(ctx, t, dev)
            ?: settingsRoute(ctx, t, dev)
            ?: batteryRoute(ctx, t, dev)
            ?: clockRoute(t, now, dev)
            ?: callRoute(ctx, s, dev, online)
            ?: smsRoute(ctx, s, dev, online)
            ?: mediaRoute(ctx, t, dev)
            ?: whereRoute(ctx, t, dev, online)
            ?: mapsRoute(ctx, s, dev)
            ?: openAppRoute(ctx, s, dev, online)
            ?: bmiRoute(t, dev)
            ?: financeRoute(t, dev)
            ?: calcRoute(s, t, dev)
            ?: unitRoute(t, dev)
            ?: funRoute(t, dev)
    }

    /** Turns the result of a phone action into a sentence. A note starting with "notification" means Android wanted a tap. */
    private fun outcome(r: PhoneActions.Result, dev: Boolean, okR: String, okH: String, failR: String, failH: String): OReply {
        if (!r.ok) return say(dev, "$failR (${r.note})", failH)
        val tap = r.note.startsWith("notification")
        return say(dev, okR + (if (tap) " Notification aayi hai, tap karo." else ""), okH + (if (tap) " नोटिफिकेशन आया है, टैप करो।" else ""))
    }

    private fun act(ctx: Context, vararg kv: Pair<String, Any>): PhoneActions.Result {
        val o = JSONObject()
        for ((k, v) in kv) o.put(k, v)
        return PhoneActions.execute(ctx, o)
    }

    // ------------------------------------------------------------------ help
    private const val HELP_ROMAN = "Bina internet ke main ye kar sakti hoon:\n" +
        "- Alarm, timer, reminder (phone ke alarm se): 'subah 6 baje alarm laga do', '10 minute ka timer', 'roz raat 10 baje alarm'\n" +
        "- Torch, volume, silent/vibrate, WiFi / Bluetooth / Location ka settings page, gaana on / off / agla / pichla, bajta alarm band / snooze (Notification access chahiye)\n" +
        "- App kholna, naam se call ya SMS (Contacts permission), rasta (Maps), meri location, time, date, battery\n" +
        "- Calculator, unit convert, EMI / SIP / GST / BMI\n" +
        "- Likhna: 'kharcha 200 chai', 'task ...', 'note ...', 'diary ...', '2 glass paani', 'weight 73.5' (net aate hi save)\n" +
        "- Padhna: tasks, reminders, plan, kharcha (aakhri sync wali copy, phone unlock hona chahiye)\n" +
        "AI jawab, mail, portfolio, search, WhatsApp, Live voice ke liye internet chahiye."
    private const val HELP_HINDI = "बिना इंटरनेट के मैं ये कर सकती हूँ: अलार्म, टाइमर, रिमाइंडर, टॉर्च, वॉल्यूम, गाना रोकना या बदलना, ऐप खोलना, नाम से कॉल या एसएमएस, रास्ता, मेरी लोकेशन, समय, तारीख, बैटरी, कैलकुलेटर, यूनिट बदलना, ईएमआई, एसआईपी, जीएसटी, बीएमआई। " +
        "खर्चा, टास्क, नोट, डायरी, पानी और वज़न लिख सकती हूँ, नेट आते ही सेव हो जाएगा। AI जवाब, मेल, पोर्टफोलियो, सर्च और व्हाट्सएप के लिए इंटरनेट चाहिए।"

    private fun helpRoute(t: List<OText.Tok>, dev: Boolean, online: Boolean): OReply? {
        val asks = has(t, K_HELP) || has(t, K_CAN) || has(t, K_Q)
        val hit = (has(t, K_OFFLINE) && asks) || (!online && has(t, K_HELP) && t.size <= 3)
        return if (hit) say(dev, HELP_ROMAN, HELP_HINDI) else null
    }

    // ------------------------------------------------------------------ alarm / timer / reminder
    private fun labelOf(t: List<OText.Tok>, used: Set<Int>): String {
        val parts = ArrayList<String>()
        for ((i, x) in t.withIndex()) {
            if (i in used || x.s in K_LABELSTOP || x.s in K_REMIND || x.s in K_ALARM || x.s in K_TIMER) continue
            parts.add(x.raw)
        }
        return parts.joinToString(" ").trim().take(40)
    }

    private fun timeRoute(ctx: Context, t: List<OText.Tok>, now: ZonedDateTime, dev: Boolean, online: Boolean): OReply? {
        val isAlarm = has(t, K_ALARM)
        val isTimer = has(t, K_TIMER)
        val isRemind = has(t, K_REMIND) || (has(t, K_YAAD) && has(t, K_DILA))
        val isWake = has(t, K_WAKE)
        if (!isAlarm && !isTimer && !isRemind && !isWake) return null
        // With internet the server keeps reminders (they survive a phone restart and ring even if the app is closed); "reminders dikhao" is a list request.
        if (isRemind && (online || has(t, K_SHOW))) return null

        val clockPresent = OTime.findClock(t, false) != null
        val durPresent = OTime.findDuration(t) != null
        if ((isAlarm || isTimer) && !clockPresent && !durPresent && (has(t, K_SHOW) || has(t, K_CANCEL))) {
            val r = act(ctx, "action" to "open_app", "name" to "clock")
            return outcome(r, dev, "Clock app khol rahi hoon. Alarm ya timer wahan se band ya badal sakte ho.", "क्लॉक ऐप खोल रही हूँ। अलार्म या टाइमर वहाँ से बंद या बदल सकते हो।",
                "Clock app nahi khul payi.", "क्लॉक ऐप नहीं खुल पाई।")
        }

        val w = OTime.parseWhen(t, now, !isRemind, isAlarm, isWake)
        if (w == null) {
            return when {
                isTimer -> say(dev, "Kitni der ka timer? Aise bolo: '10 minute ka timer'.", "कितनी देर का टाइमर? ऐसे बोलो: दस मिनट का टाइमर।")
                isRemind -> say(dev, "Kab yaad dilau? Aise bolo: '10 minute baad chai ka reminder' ya 'kal subah 9 baje reminder doodh'.", "कब याद दिलाऊँ? ऐसे बोलो: दस मिनट बाद चाय का रिमाइंडर।")
                isAlarm -> say(dev, "Kitne baje ka alarm? Aise bolo: 'subah 6 baje alarm laga do'.", "कितने बजे का अलार्म? ऐसे बोलो: सुबह छह बजे अलार्म लगा दो।")
                else -> null
            }
        }

        val label = if (isRemind) labelOf(t, w.used) else ""
        val tag = if (label.isNotEmpty()) " ($label)" else ""

        if (w.relative) {
            val secs = Duration.between(now, w.at).seconds
            if (secs < 1 || secs > 86_400) return say(dev, "Timer 1 second se 24 ghante ke beech ka hi lag sakta hai.", "टाइमर एक सेकंड से चौबीस घंटे के बीच का ही लग सकता है।")
            val r = act(ctx, "action" to "timer", "seconds" to secs.toInt(), "label" to label.ifEmpty { "KIRA" })
            val kindR = if (isRemind) "reminder" else "timer"
            val kindH = if (isRemind) "रिमाइंडर" else "टाइमर"
            return outcome(r, dev, "${OTime.durRoman(secs)} ka $kindR laga diya$tag.", "${OTime.durHindi(secs)} का $kindH लगा दिया$tag।", "Timer nahi laga paya.", "टाइमर नहीं लग पाया।")
        }

        // A clock time: an alarm in the phone's Clock app. Android rings an alarm at the NEXT time that clock reading comes round,
        // so a time further away than that is saved as a weekly alarm on that weekday.
        val today = now.toLocalDate()
        val todayAt = ZonedDateTime.of(today, LocalTime.of(w.hour, w.minute), now.zone)
        val nextDate = if (todayAt.isAfter(now)) today else today.plusDays(1)
        val days = ArrayList<Int>()
        var weekly = false
        if (w.repeatMask != 0) {
            for (b in 0..6) if (w.repeatMask and (1 shl b) != 0) days.add(b + 1)
        } else if (w.at.toLocalDate() != nextDate) {
            days.add(OTime.weekdayIndex(w.at.dayOfWeek) + 1); weekly = true
        }
        val p = JSONObject().put("action", "alarm").put("hour", w.hour).put("minute", w.minute).put("label", if (label.isNotEmpty()) label else "KIRA")
        if (days.isNotEmpty()) p.put("days", JSONArray(days))
        val r = PhoneActions.execute(ctx, p)

        val whenR = (if (w.repeatMask != 0) OTime.repeatRoman(w.repeatMask) + " " else OTime.dayWordRoman(w.at, now) + " ") + OTime.clockRoman(w.hour, w.minute)
        val whenH = (if (w.repeatMask != 0) OTime.repeatHindi(w.repeatMask) + " " else OTime.dayWordHindi(w.at, now) + " ") + OTime.clockHindi(w.hour, w.minute)
        val extraR = (if (weekly) " Android ek hi din ka alarm date ke saath nahi leta, isliye ye har hafte bajega; ek baar baj jaye to band kar dena." else "") +
            (if (w.ambiguous) " Subah/shaam nahi bola tha, galat lage to 'subah' ya 'shaam' ke saath dobara bolo." else "")
        val extraH = (if (weekly) " यह हर हफ़्ते बजेगा, एक बार बज जाए तो बंद कर देना।" else "") + (if (w.ambiguous) " सुबह या शाम नहीं बोला था, गलत लगे तो दोबारा बोलो।" else "")
        val kindR = if (isRemind) "Reminder (phone ke alarm ke roop mein)" else "Alarm"
        val kindH = if (isRemind) "रिमाइंडर (अलार्म के रूप में)" else "अलार्म"
        return outcome(r, dev, "$kindR laga diya: $whenR$tag.$extraR", "$kindH लगा दिया: $whenH$tag।$extraH", "Alarm nahi laga paya.", "अलार्म नहीं लग पाया।")
    }

    // ------------------------------------------------------------------ torch, volume, ringer, settings pages, battery
    private fun torchRoute(ctx: Context, t: List<OText.Tok>, dev: Boolean): OReply? {
        if (!has(t, K_TORCH)) return null
        val off = has(t, K_OFF) && !has(t, K_ON)
        val r = act(ctx, "action" to "torch", "on" to !off)
        return outcome(r, dev, if (off) "Torch band kar di." else "Torch chalu kar di.", if (off) "टॉर्च बंद कर दी।" else "टॉर्च चालू कर दी।", "Torch nahi chal payi.", "टॉर्च नहीं चल पाई।")
    }

    private fun volumeRoute(ctx: Context, t: List<OText.Tok>, dev: Boolean): OReply? {
        if (!has(t, K_VOL)) return null
        val up = has(t, K_UP); val down = has(t, K_DOWN); val mute = has(t, K_MUTE); val full = has(t, K_FULL)
        val pct = t.firstNotNullOfOrNull { x -> if (DIG3.matches(x.raw)) x.raw.toInt() else null }
        if (!up && !down && !mute && !full && pct == null) return null
        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        if (max <= 0) return null
        try {
            when {
                mute -> am.setStreamVolume(AudioManager.STREAM_MUSIC, 0, AudioManager.FLAG_SHOW_UI)
                full -> am.setStreamVolume(AudioManager.STREAM_MUSIC, max, AudioManager.FLAG_SHOW_UI)
                pct != null && !up && !down && pct in 0..100 -> am.setStreamVolume(AudioManager.STREAM_MUSIC, (max * pct / 100.0).roundToInt(), AudioManager.FLAG_SHOW_UI)
                up -> repeat(2) { am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, if (it == 0) AudioManager.FLAG_SHOW_UI else 0) }
                else -> repeat(2) { am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, if (it == 0) AudioManager.FLAG_SHOW_UI else 0) }
            }
        } catch (e: Exception) {
            return say(dev, "Volume badal nahi payi.", "वॉल्यूम नहीं बदल पाई।")
        }
        val cur = am.getStreamVolume(AudioManager.STREAM_MUSIC) * 100 / max
        return say(dev, "Volume ab $cur% hai.", "वॉल्यूम अब $cur प्रतिशत है।")
    }

    private fun ringerRoute(ctx: Context, t: List<OText.Tok>, dev: Boolean): OReply? {
        val silent = has(t, K_SILENT)
        val normalWord = has(t, K_RINGER) || (has(t, K_NORMAL) && has(t, K_MODE))
        if (!silent && !normalWord) return null
        val off = has(t, K_OFF); val unmute = has(t, K_UNMUTE)
        val wantSilent = if (silent) !(off || unmute) else off
        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        try {
            am.ringerMode = if (wantSilent) AudioManager.RINGER_MODE_VIBRATE else AudioManager.RINGER_MODE_NORMAL
        } catch (e: Exception) {
            return say(dev, "Android ne ringer badalne ki ijazat nahi di (Do Not Disturb ki setting dekho).", "एंड्रॉइड ने रिंगर बदलने की इजाज़त नहीं दी।")
        }
        return if (wantSilent) say(dev, "Phone vibrate mode par hai. (Poora silent Android ke Do Not Disturb se hota hai.)", "फ़ोन वाइब्रेट मोड पर है।")
        else say(dev, "Ringer wapas normal kar diya.", "रिंगर वापस नॉर्मल कर दिया।")
    }

    private fun settingsRoute(ctx: Context, t: List<OText.Tok>, dev: Boolean): OReply? {
        val page: String
        val nameR: String
        when {
            has(t, K_WIFI) -> { page = "wifi"; nameR = "WiFi" }
            has(t, K_BT) -> { page = "bluetooth"; nameR = "Bluetooth" }
            has(t, K_AIR) && has(t, K_MODE) -> { page = "airplane"; nameR = "Airplane mode" }
            has(t, K_LOC) && !has(t, K_MY) -> { page = "location"; nameR = "Location" }
            has(t, K_BRIGHT) -> { page = "display"; nameR = "Display / brightness" }
            has(t, K_SAVER) && has(t, K_BATT) -> { page = "battery_saver"; nameR = "Battery saver" }
            has(t, K_HOT) -> { page = "hotspot"; nameR = "Hotspot" }
            else -> return null
        }
        if (!(has(t, K_ON) || has(t, K_OFF) || has(t, K_SHOW) || has(t, K_SET))) return null
        val r = act(ctx, "action" to "settings_page", "page" to page)
        return outcome(r, dev,
            "Android 10+ app ko $nameR seedha on/off nahi karne deta, isliye iska settings page khol diya hai: wahan ek tap.",
            "एंड्रॉइड ऐप को सीधे ऑन-ऑफ नहीं करने देता, इसलिए $nameR का सेटिंग्स पेज खोल दिया है, वहाँ एक टैप करो।",
            "$nameR ka settings page nahi khul paya.", "सेटिंग्स पेज नहीं खुल पाया।")
    }

    private fun batteryRoute(ctx: Context, t: List<OText.Tok>, dev: Boolean): OReply? {
        if (!has(t, K_BATT) || has(t, K_SAVER)) return null
        val bm = ctx.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val pct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        val st = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val status = st?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        if (pct <= 0) return null
        return say(dev, "Battery $pct% hai${if (charging) " aur charge ho rahi hai" else ""}.", "बैटरी $pct प्रतिशत है${if (charging) " और चार्ज हो रही है" else ""}।")
    }

    // ------------------------------------------------------------------ time and date (the phone's own clock)
    private fun clockRoute(t: List<OText.Tok>, now: ZonedDateTime, dev: Boolean): OReply? {
        if (t.any { DIG.matches(it.raw) || it.raw.contains(':') }) return null
        if (t.any { it.raw == "mein" || it.raw == "me" || it.raw == "में" || it.raw == "in" }) return null // "London mein kitne baje" needs the server's world-time skill
        val timeQ = (has(t, K_KITNE) && has(t, K_BAJE)) || (has(t, K_TIME) && has(t, K_Q))
        if (timeQ) {
            val r = OTime.clockRoman(now.hour, now.minute); val h = OTime.clockHindi(now.hour, now.minute)
            return say(dev, "Abhi $r hain.", "अभी $h हैं।")
        }
        // "kal kaun sa din hoga", "parso kya tareekh hai", "kal kya din tha": kal / parso mean tomorrow or yesterday depending on the tense
        val rawLow = t.map { it.raw.lowercase() }
        val past = rawLow.any { it in setOf("tha", "thi", "the", "था", "थी", "थे", "beeta", "bita", "gaya", "yesterday") }
        val off = when {
            rawLow.any { it == "kal" || it == "कल" } -> if (past) -1 else 1
            rawLow.any { it == "parso" || it == "parson" || it == "परसों" || it == "परसो" } -> if (past) -2 else 2
            rawLow.contains("tomorrow") -> 1
            rawLow.contains("yesterday") -> -1
            else -> 0
        }
        if (off != 0 && !has(t, K_TODAY) && (has(t, K_DATE) || (has(t, K_DAYW) && (has(t, K_Q) || has(t, K_WHICH))))) {
            val d = now.plusDays(off.toLong()); val wd = OTime.weekdayIndex(d.dayOfWeek)
            val wordR = when (off) { 1 -> "Kal"; 2 -> "Parso"; -1 -> "Kal"; else -> "Parso" }
            val wordH = when (off) { 1, -1 -> "कल"; else -> "परसों" }
            val tailR = if (off > 0) "hoga" else "tha"; val tailH = if (off > 0) "होगा" else "था"
            return say(dev, "$wordR ${OTime.WEEKDAY_ROMAN[wd]}, ${d.dayOfMonth} ${OTime.MONTHS_ROMAN[d.monthValue - 1]} ${d.year} $tailR.",
                "$wordH ${OTime.WEEKDAY_HINDI[wd]}, ${d.dayOfMonth} ${OTime.MONTHS_HINDI[d.monthValue - 1]} ${d.year} $tailH।")
        }
        val dateQ = (has(t, K_TODAY) && (has(t, K_DATE) || has(t, K_DAYW))) || (has(t, K_DATE) && has(t, K_Q))
        if (dateQ && !has(t, K_BATT)) {
            val wd = OTime.weekdayIndex(now.dayOfWeek)
            return say(dev, "Aaj ${OTime.WEEKDAY_ROMAN[wd]}, ${now.dayOfMonth} ${OTime.MONTHS_ROMAN[now.monthValue - 1]} ${now.year} hai.",
                "आज ${OTime.WEEKDAY_HINDI[wd]}, ${now.dayOfMonth} ${OTime.MONTHS_HINDI[now.monthValue - 1]} ${now.year} है।")
        }
        return null
    }

    // ------------------------------------------------------------------ call, SMS draft, music keys, my location, maps, open app
    private val CALL1 = Regex("^(?:call|dial|कॉल|डायल)\\s+(?:to\\s+)?(.+)$", I)
    private val CALL2 = Regex("^(.+?)\\s+(?:ko|को)\\s+(?:call|phone|fon|dial|कॉल|फोन|फ़ोन|डायल)(?:\\s+(?:karo|kar do|kardo|lagao|laga do|lagado|milao|mila do|kijiye|करो|कर दो|लगाओ|लगा दो|मिलाओ|मिला दो))?$", I)
    private val NUMBER = Regex("^\\+?[\\d\\s-]{5,20}$")
    private val CALL_FILL = setOf("karo", "kar", "do", "please", "pls", "to", "mera", "meri", "mere", "ko", "ek", "zara", "करो", "कर", "दो", "जरा")

    private fun callRoute(ctx: Context, s: String, dev: Boolean, online: Boolean): OReply? {
        val m = CALL2.find(s) ?: CALL1.find(s) ?: return null
        val who = m.groupValues[1].trim().split(' ').filter { it.isNotEmpty() && it.lowercase() !in CALL_FILL }.joinToString(" ")
        if (who.isEmpty()) return say(dev, "Kise call karna hai? Aise bolo: 'Rahul ko call karo'.", "किसे कॉल करना है? ऐसे बोलो: राहुल को कॉल करो।")
        val asDigits = OText.asciiDigits(who)
        if (NUMBER.matches(asDigits)) {
            val num = asDigits.replace(Regex("[\\s-]"), "")
            val r = act(ctx, "action" to "dial", "number" to num)
            return outcome(r, dev, "Dialer khol diya, $num bhara hua hai. Call aap dabao.", "डायलर खोल दिया, नंबर भरा हुआ है। कॉल आप दबाओ।", "Dialer nahi khul paya.", "डायलर नहीं खुल पाया।")
        }
        if (!ContactLookup.granted(ctx)) {
            return if (online) null else say(dev, "Naam se call ke liye Contacts ki permission chahiye: App > Settings > 'Offline: naam se call'. Number bolkar bhi call lag sakti hai.",
                "नाम से कॉल के लिए कॉन्टैक्ट्स की अनुमति चाहिए। सेटिंग्स में दे सकते हो।")
        }
        val hit = ContactLookup.find(ctx, who)
        if (hit == null) return if (online) null else say(dev, "'$who' naam ka contact nahi mila.", "$who नाम का संपर्क नहीं मिला।")
        val num = hit.number.replace(Regex("[\\s-]"), "")
        val r = act(ctx, "action" to "dial", "number" to num)
        return outcome(r, dev, "${hit.name} ka number dialer mein daal diya. Call aap dabao.", "${hit.name} का नंबर डायलर में डाल दिया। कॉल आप दबाओ।", "Dialer nahi khul paya.", "डायलर नहीं खुल पाया।")
    }

    // "Mummy ko sms bhejo ki ghar aa raha hoon": the message app opens with the text filled in, Boss presses send.
    private val SMS = Regex("^(.+?)\\s+(?:ko|को)\\s+(sms|एसएमएस|text|message|मैसेज|msg|संदेश)\\s+(?:bhejo|bhej do|bhejna|bhej|send|karo|likho|भेजो|भेज दो|भेजना|करो|लिखो)(?:\\s+(?:ki|ke liye|that|कि))?\\s*(.*)$", I)
    private val SMS_ONLY = OText.k("sms", "एसएमएस", "text")

    private fun smsRoute(ctx: Context, s: String, dev: Boolean, online: Boolean): OReply? {
        val m = SMS.find(s) ?: return null
        // "message" usually means WhatsApp, which needs the internet and the server: only a clear "sms" is handled while online.
        if (online && OText.skel(m.groupValues[2]) !in SMS_ONLY) return null
        val who = m.groupValues[1].trim().split(' ').filter { it.isNotEmpty() && it.lowercase() !in CALL_FILL }.joinToString(" ")
        val body = m.groupValues[3].trim().take(300)
        if (who.isEmpty()) return say(dev, "Kisko SMS bhejna hai? Aise bolo: 'Mummy ko sms bhejo ki ghar aa raha hoon'.", "किसको एसएमएस भेजना है? ऐसे बोलो: मम्मी को एसएमएस भेजो कि घर आ रहा हूँ।")
        val asDigits = OText.asciiDigits(who)
        var name = who
        val num: String
        if (NUMBER.matches(asDigits)) {
            num = asDigits.replace(Regex("[\\s-]"), "")
        } else {
            if (!ContactLookup.granted(ctx)) {
                return if (online) null else say(dev, "Naam se SMS ke liye Contacts ki permission chahiye. Number bolkar bhi SMS ho sakta hai.", "नाम से एसएमएस के लिए कॉन्टैक्ट्स की अनुमति चाहिए।")
            }
            val hit = ContactLookup.find(ctx, who)
            if (hit == null) return if (online) null else say(dev, "'$who' naam ka contact nahi mila.", "$who नाम का संपर्क नहीं मिला।")
            name = hit.name
            num = hit.number.replace(Regex("[\\s-]"), "")
        }
        val r = act(ctx, "action" to "sms", "number" to num, "text" to body)
        return outcome(r, dev, "$name ke liye SMS taiyar hai, message app khul gaya. Bhejna aap dabao.", "$name के लिए एसएमएस तैयार है, मैसेज ऐप खुल गया। भेजना आप दबाओ।",
            "Message app nahi khul paya.", "मैसेज ऐप नहीं खुल पाया।")
    }

    // v5.9.1: "alarm band karo", "timer off", "snooze", or (while something rings) just "band karo" / "stop". Presses the clock app's own Dismiss / Snooze button
    // (needs Notification access). If nothing is ringing this returns null, so "6 baje wala alarm band karo" still opens the Clock app as before.
    private fun alarmStopRoute(ctx: Context, t: List<OText.Tok>, dev: Boolean): OReply? {
        val stop = has(t, K_A_STOP); val snooze = has(t, K_A_SNOOZE)
        if (!stop && !snooze) return null
        if (t.size > 6) return null
        val named = has(t, K_ALARM) || has(t, K_TIMER)
        if (named) { if (OTime.findClock(t, false) != null || OTime.findDuration(t) != null) return null }
        else if (t.size > 3 || !AlarmCtl.isRinging(ctx)) return null
        val wantSnooze = snooze && !stop
        return when (AlarmCtl.press(ctx, wantSnooze)) {
            AlarmCtl.R.DONE -> if (wantSnooze) say(dev, "Alarm snooze kar diya.", "अलार्म स्नूज़ कर दिया।") else say(dev, "Alarm band kar diya.", "अलार्म बंद कर दिया।")
            AlarmCtl.R.NONE -> null
            AlarmCtl.R.NO_ACCESS -> { act(ctx, "action" to "open_app", "name" to "clock")
                say(dev, "Clock app khol rahi hoon. Bajta alarm seedha band karne ke liye Settings > Notification access mein KIRA ON karo.",
                    "क्लॉक ऐप खोल रही हूँ। बजता अलार्म सीधे बंद करने के लिए सेटिंग्स में नोटिफिकेशन एक्सेस में KIRA ऑन करो।") }
            AlarmCtl.R.NO_BUTTON -> say(dev, "Alarm ki notification mein band karne ka button nahi mila. Clock app se band karo.", "अलार्म की नोटिफिकेशन में बंद करने का बटन नहीं मिला। क्लॉक ऐप से बंद करो।")
        }
    }

    // Music keys: pause / play / next / previous reach whatever music app is playing. Without the word "gaana"/"music" only the clear
    // one-word commands count ("pause", "next", "agla"); "band karo" alone is not about music.
    // v5.9.1: also "music on / off", "gaana chalu / band kar do". "play <something else>" ("play kishore kumar songs") is a search for the server, not a music key.
    private fun mediaRoute(ctx: Context, t: List<OText.Tok>, dev: Boolean): OReply? {
        val song = has(t, K_SONG)
        if (!song && !(t.size <= 2 && has(t, K_SOLO))) return null
        if (t.size > 6) return null
        val key: String; val nameR: String; val nameH: String
        when {
            has(t, K_M_NEXT) -> { key = "next"; nameR = "Agla gaana"; nameH = "अगला गाना" }
            has(t, K_M_PREV) -> { key = "previous"; nameR = "Pichla gaana"; nameH = "पिछला गाना" }
            has(t, K_M_PAUSE) -> { key = "pause"; nameR = "Gaana pause kar diya"; nameH = "गाना रोक दिया" }
            has(t, K_M_PLAY) -> {
                if (t.size > 2 && t.any { it.s !in K_SONG && it.s !in K_SOLO && it.s !in K_M_PLAY && it.s !in K_M_FILL }) return null
                key = "play"; nameR = "Gaana chala diya"; nameH = "गाना चला दिया"
            }
            else -> return null
        }
        val r = act(ctx, "action" to "media", "key" to key)
        if (!r.ok) return say(dev, "Music key nahi bhej payi (${r.note}).", "म्यूजिक कमांड नहीं भेज पाई।")
        return say(dev, "$nameR.", "$nameH।")
    }

    // "meri location kya hai" / "main kahan hoon": the phone's own last fix, shown in Maps.
    private fun whereRoute(ctx: Context, t: List<OText.Tok>, dev: Boolean, online: Boolean): OReply? {
        if (t.size > 6) return null
        val ask = (has(t, K_LOC) && has(t, K_MY)) || (has(t, K_WHERE) && has(t, K_ME))
        if (!ask) return null
        if (!Where.granted(ctx)) return if (online) null else say(dev, "Location ki permission nahi hai. App ki settings mein de do.", "लोकेशन की अनुमति नहीं है।")
        val l = Where.last(ctx) ?: return if (online) null else say(dev, "Abhi location nahi mil rahi. Location on karke dobara poochho.", "अभी लोकेशन नहीं मिल रही।")
        val ageMin = (System.currentTimeMillis() - l.time) / 60_000
        val r = act(ctx, "action" to "maps", "query" to "", "navigate" to false)
        val coords = "${OMath.trim(l.latitude, 5)}, ${OMath.trim(l.longitude, 5)}"
        val old = if (ageMin > 5) " (${if (ageMin < 90) "$ageMin minute" else "${ageMin / 60} ghante"} purani)" else ""
        return outcome(r, dev, "Aap yahan ho: $coords$old. Maps mein dikha rahi hoon.", "आप यहाँ हो: $coords। मैप्स में दिखा रही हूँ।", "Maps nahi khul paya.", "मैप्स नहीं खुल पाया।")
    }

    private val NAV1 = Regex("^(?:navigate|directions?|route)\\s+(?:to\\s+)?(.{2,80})$", I)
    private val NAV2 = Regex("^(.{2,80}?)\\s+(?:ka|ki|ke|tak ka|tak ki|का|की|के|तक का|तक की)\\s+(?:rasta|raasta|route|रास्ता|रूट)(?:\\s+(?:dikhao|batao|chalu karo|dikhaiye|दिखाओ|बताओ|चालू करो))?$", I)
    private val NEAR1 = Regex("^(?:mere paas|near me|nearby|paas mein|paas me|मेरे पास|आस पास|आसपास)\\s+(.{2,60})$", I)
    private val NEAR2 = Regex("^(.{2,60}?)\\s+(?:mere paas|near me|nearby|paas mein|paas me|मेरे पास|आस पास|आसपास)$", I)

    private fun mapsRoute(ctx: Context, s: String, dev: Boolean): OReply? {
        val nav = NAV1.find(s) ?: NAV2.find(s)
        val near = if (nav == null) (NEAR1.find(s) ?: NEAR2.find(s)) else null
        val m = nav ?: near ?: return null
        val q = m.groupValues[1].trim()
        if (q.isEmpty() || Regex("\\b(kya|kitne|kitna|what|how)\\b", I).containsMatchIn(q)) return null
        val r = act(ctx, "action" to "maps", "query" to q, "navigate" to (nav != null))
        return outcome(r, dev, if (nav != null) "Maps mein '$q' ka rasta khol rahi hoon." else "Maps mein '$q' (aas-paas) dhoondh rahi hoon.",
            if (nav != null) "मैप्स में $q का रास्ता खोल रही हूँ।" else "मैप्स में $q आस-पास ढूँढ रही हूँ।", "Maps nahi khul paya.", "मैप्स नहीं खुल पाया।")
    }

    private val OPEN1 = Regex("^(?:open|launch)\\s+([\\p{L}\\p{M}0-9 .&+-]{2,30})$", I)
    private val OPEN2 = Regex("^([\\p{L}\\p{M}0-9 .&+-]{2,30}?)\\s+(?:kholo|khol do|khol de|kholna|khol dijiye|chalu karo|chalu kar do|chalao|chala do|open karo|open kar do|खोलो|खोल दो|खोलिए|चालू करो|चलाओ|चला दो)$", I)
    private val NOT_APP = Regex("^(torch|alarm|timer|reminders?|wifi|bluetooth|location|gps|hotspot|silent|mute|volume|brightness|portfolio|watchlist|plan|tasks?|mail|inbox|calendar|live|mic|wake ?word|kira|dashboard|pomodoro|pomo|focus|notes?|diary|journal|habits?)$", I)

    private fun openAppRoute(ctx: Context, s: String, dev: Boolean, online: Boolean): OReply? {
        val m = OPEN1.find(s) ?: OPEN2.find(s) ?: return null
        val name = m.groupValues[1].trim()
        if (NOT_APP.matches(name)) return null
        val r = act(ctx, "action" to "open_app", "name" to name)
        if (!r.ok) return if (online) null else say(dev, "'$name' naam ki app nahi mili.", "$name नाम की ऐप नहीं मिली।")
        return outcome(r, dev, "$name khol rahi hoon.", "$name खोल रही हूँ।", "App nahi khul payi.", "ऐप नहीं खुल पाई।")
    }

    // ------------------------------------------------------------------ numbers: quantities, BMI, EMI / SIP / GST, calculator, units
    /** A number at token i: (value, tokens used). Digits (any length), decimals, "dedh", "sava 6", Hindi/Roman number words. */
    private fun numAt(t: List<OText.Tok>, i: Int): Pair<Double, Int>? {
        if (i < 0 || i >= t.size) return null
        val x = t[i]
        Nums.FRACTION[x.s]?.let { return it to 1 }
        Nums.OFFSET[x.s]?.let { off -> val n = numAt(t, i + 1) ?: return null; return (n.first + off) to (n.second + 1) }
        if (DEC.matches(x.raw)) return x.raw.toDouble() to 1
        if (DIG.matches(x.raw) && x.raw.length <= 15) return x.raw.toDouble() to 1
        val n = Nums.at(t, i) ?: return null
        return n.first.toDouble() to n.second
    }

    private class Q(val v: Double, val unit: String)

    /** Every number with its multiplier (lakh, crore, hazar, k) and unit (percent, year, month, kg, cm ...). "5 lakh 10 percent 5 saal" -> 500000, 10%, 5 years. */
    private fun quantities(t: List<OText.Tok>): List<Q> {
        val out = ArrayList<Q>()
        var i = 0
        while (i < t.size) {
            val n = numAt(t, i)
            if (n == null) { i++; continue }
            var v = n.first
            var j = i + n.second
            val mult = t.getOrNull(j)?.let { MULT[it.s] }
            if (mult != null) { v *= mult; j++ }
            val u = t.getOrNull(j)?.let { UQ[it.s] } ?: ""
            if (u.isNotEmpty()) j++
            out.add(Q(v, u))
            i = j
        }
        return out
    }

    private fun bmiRoute(t: List<OText.Tok>, dev: Boolean): OReply? {
        if (!has(t, K_BMI)) return null
        val q = quantities(t)
        var kg = q.firstOrNull { it.unit == "kg" }?.v
        val cmDirect = q.firstOrNull { it.unit == "cm" }?.v
        val ft = q.firstOrNull { it.unit == "ft" }?.v
        val inch = q.firstOrNull { it.unit == "inch" }?.v ?: 0.0
        var cm = cmDirect ?: (if (ft != null) ft * 30.48 + inch * 2.54 else null)
        // "1.7 meter"
        if (cm == null) for ((i, x) in t.withIndex()) if ((DEC.matches(x.raw) || DIG.matches(x.raw)) && t.getOrNull(i + 1)?.raw?.lowercase() in setOf("meter", "metre", "mtr", "m", "मीटर")) { cm = x.raw.toDouble() * 100; break }
        // "bmi 70 175" / "bmi weight 80 height 180" / "bmi 65 kg 170": the numbers without a unit
        if (kg == null || cm == null) {
            val bare = q.filter { it.unit.isEmpty() }.map { it.v }.toMutableList()
            if (cm == null && kg != null) bare.firstOrNull { (it in 100.0..250.0) || (it in 1.0..2.5) }?.let { cm = if (it < 10) it * 100 else it }
            else if (kg == null && cm != null) bare.firstOrNull { it in 20.0..300.0 }?.let { kg = it }
            else if (kg == null && cm == null && bare.size >= 2) {
                val a = bare[0]; val b = bare[1]
                if (a in 20.0..300.0 && (b in 100.0..250.0 || b in 1.0..2.5) && !(a >= 130 && b < 130)) { kg = a; cm = if (b < 10) b * 100 else b }
                else if (b in 20.0..300.0 && (a in 100.0..250.0 || a in 1.0..2.5)) { kg = b; cm = if (a < 10) a * 100 else a }
            }
        }
        if (kg == null || cm == null) return say(dev, "BMI ke liye aise bolo: 'BMI 70 kg 170 cm'.", "बीएमआई के लिए ऐसे बोलो: बीएमआई सत्तर किलो एक सौ सत्तर सेंटीमीटर।")
        return try { val txt = OMath.bmi(kg, cm); say(dev, txt, txt) } catch (e: OMath.Bad) { val m = e.message ?: "Sahi value bolo."; say(dev, m, m) }
    }

    private fun financeRoute(t: List<OText.Tok>, dev: Boolean): OReply? {
        val emi = has(t, K_EMI); val sip = has(t, K_SIP); val gst = has(t, K_GST)
        if (!emi && !sip && !gst) return null
        val q = quantities(t)
        val money = q.filter { it.unit.isEmpty() }.maxByOrNull { it.v }?.v
        val rate = q.firstOrNull { it.unit == "percent" }?.v
        val years = q.firstOrNull { it.unit == "year" }?.v
        val months = q.firstOrNull { it.unit == "month" }?.v
        val howto = when {
            emi -> "EMI ke liye aise bolo: 'EMI 5 lakh 9 percent 5 saal'."
            sip -> "SIP ke liye aise bolo: 'SIP 5000 12 percent 10 saal'."
            else -> "GST ke liye aise bolo: '1000 par 18 percent GST' ya 'GST remove 1180'."
        }
        val ask = say(dev, howto, howto)
        try {
            val txt: String = when {
                emi -> {
                    val mo = if (years != null) (years * 12).roundToInt() else months?.roundToInt()
                    if (money == null || rate == null || mo == null) return ask
                    OMath.emi(money, rate, mo)
                }
                sip -> {
                    val yr = years ?: (if (months != null) months / 12 else null)
                    if (money == null || rate == null || yr == null) return ask
                    OMath.sip(money, rate, yr)
                }
                else -> {
                    if (money == null) return ask
                    OMath.gst(money, rate ?: 18.0, has(t, K_REMOVE))
                }
            }
            return say(dev, txt, txt)
        } catch (e: OMath.Bad) {
            val m = e.message ?: "Sahi value bolo."
            return say(dev, m, m)
        }
    }

    private val RAW_EXPR = Regex("^[0-9+\\-*/^().,%x×÷\\s]+$")
    private val PCT_OF1 = Regex("(\\d+(?:\\.\\d+)?)\\s*percent\\s*(?:of|ka|ki|ke)\\s*(\\d+(?:\\.\\d+)?)")
    private val PCT_OF2 = Regex("(\\d+(?:\\.\\d+)?)\\s*(?:ka|ki|ke|of)\\s*(\\d+(?:\\.\\d+)?)\\s*percent")
    private val SQRT = Regex("(?:sqrt(?: of)?|square root(?: of)?|root(?: of)?|वर्गमूल(?: of)?)\\s*(\\d+(?:\\.\\d+)?)")
    private val PCT_OUTOF = Regex("(\\d+(?:\\.\\d+)?)\\s*(?:mein|me|में)\\s*(?:se|से)\\s*(\\d+(?:\\.\\d+)?)\\s*(?:percent|%|प्रतिशत)(?:\\s*(kam|ghata\\w*|minus|कम|घटा\\w*))?")
    private val POW = Regex("(\\d+(?:\\.\\d+)?)\\s*(?:ki |ka |ke )?(?:power|raised to|raise to|pow)\\s*(\\d+(?:\\.\\d+)?)")
    private val SQ1 = Regex("square of\\s*(\\d+(?:\\.\\d+)?)")
    private val SQ2 = Regex("(\\d+(?:\\.\\d+)?)\\s*(?:ka|ki|ke)?\\s*(?:square|वर्ग)(?!\\s*(?:root|मूल))")

    private fun calcReply(dev: Boolean, shown: String, v: Double): OReply {
        val res = OMath.trim(v, 6)
        return say(dev, "$shown = $res", "जवाब $res")
    }

    /** "ek sau bees" -> 120, "paanch hazaar" -> 5000, "5 lakh" -> 500000, so spoken sums work. A lone "do" stays a filler word unless an operator comes right before it. */
    private fun foldNumbers(t: List<OText.Tok>): List<OText.Tok> {
        fun isOp(x: OText.Tok?) = x != null && ((x.raw.length == 1 && x.raw in "+-*/^×÷") || x.s in OPW)
        fun one(x: OText.Tok): Double? = when {
            DEC.matches(x.raw) -> x.raw.toDouble()
            DIG.matches(x.raw) && x.raw.length <= 15 -> x.raw.toDouble()
            else -> Nums.at(listOf(x), 0)?.takeIf { it.second == 1 }?.first?.toDouble()
        }
        val out = ArrayList<OText.Tok>()
        var i = 0
        while (i < t.size) {
            var total = 0.0; var grp = 0.0; var j = i; var words = 0; var any = false; var lastNum = false
            while (j < t.size) {
                val x = t[j]
                val m = MULT[x.s]
                val v = one(x)
                if (m != null && any) {
                    if (m == 100.0) grp = if (grp == 0.0) 100.0 else grp * 100 else { total += (if (grp == 0.0) 1.0 else grp) * m; grp = 0.0 }
                    lastNum = false; words++; j++
                } else if (v != null && !lastNum) {
                    grp += v; any = true; lastNum = true; words++; j++
                } else break
            }
            if (!any) { out.add(t[i]); i++; continue }
            // a bare "do" / "no" is an ordinary word unless an operator comes right before it
            val bare = words == 1 && !DIG.matches(t[i].raw) && !DEC.matches(t[i].raw) && t[i].raw.lowercase().let { it == "do" || it == "no" || it == "दो" }
            if (bare && !isOp(out.lastOrNull())) { out.add(t[i]); i++; continue }
            val v = total + grp
            val txt = if (v == Math.floor(v) && v < 1e15) v.toLong().toString() else v.toString()
            out.add(OText.Tok(txt, txt)); i = j
        }
        return out
    }

    private fun calcRoute(s: String, t: List<OText.Tok>, dev: Boolean): OReply? {
        val low = OText.prep(s)
        // 1) a typed expression: (1250*18)/100, 2400*15%
        if (RAW_EXPR.matches(s) && s.any { it.isDigit() } && (s.any { it in "+*/^×÷%" } || Regex("\\d\\s*[-x]\\s*\\d").containsMatchIn(s))) {
            if (Regex("^\\+?\\d[\\d\\s-]{6,}$").matches(s) || Regex("\\d+/\\d+/\\d+").containsMatchIn(s)) return null // a phone number or a date, not a sum
            return try { calcReply(dev, s, OMath.eval(s)) } catch (e: OMath.Bad) { null }
        }
        // 2) spoken forms
        PCT_OF1.find(low)?.let { m -> val a = m.groupValues[1].toDouble(); val b = m.groupValues[2].toDouble(); return calcReply(dev, "${OMath.trim(a)}% of ${OMath.trim(b)}", a * b / 100) }
        PCT_OF2.find(low)?.let { m -> val a = m.groupValues[1].toDouble(); val b = m.groupValues[2].toDouble(); return calcReply(dev, "${OMath.trim(b)}% of ${OMath.trim(a)}", a * b / 100) }
        PCT_OUTOF.find(low)?.let { m ->
            val a = m.groupValues[1].toDouble(); val b = m.groupValues[2].toDouble()
            return if (m.groupValues[3].isNotEmpty()) calcReply(dev, "${OMath.trim(a)} - ${OMath.trim(b)}%", a - a * b / 100)
            else calcReply(dev, "${OMath.trim(b)}% of ${OMath.trim(a)}", a * b / 100)
        }
        POW.find(low)?.let { m -> val a = m.groupValues[1].toDouble(); val b = m.groupValues[2].toDouble(); val v = Math.pow(a, b); if (v.isFinite()) return calcReply(dev, "${OMath.trim(a)}^${OMath.trim(b)}", v) }
        SQRT.find(low)?.let { m -> val a = m.groupValues[1].toDouble(); return calcReply(dev, "sqrt(${OMath.trim(a)})", Math.sqrt(a)) }
        (SQ1.find(low) ?: SQ2.find(low))?.let { m -> val a = m.groupValues[1].toDouble(); return calcReply(dev, "${OMath.trim(a)}^2", a * a) }
        // 3) "5 plus 3", "100 divided by 4", "12 guna 5 kitna hota hai": only numbers, operator words and filler words may appear
        val sb = StringBuilder()
        var nums = 0; var ops = 0
        for (x in foldNumbers(t)) {
            val raw = x.raw
            when {
                DIG.matches(raw) || DEC.matches(raw) -> { sb.append(' ').append(raw); nums++ }
                raw.length == 1 && raw in "+-*/^×÷" -> { sb.append(' ').append(raw); ops++ }
                x.s in OPW -> { val o = OPW[x.s] ?: ""; sb.append(' ').append(o); if (o != "%") ops++ }
                x.s in K_CALCSTOP -> { }
                else -> return null
            }
        }
        if (nums < 2 || ops < 1) return null
        val expr = sb.toString().trim()
        return try { calcReply(dev, expr, OMath.eval(expr)) } catch (e: OMath.Bad) { null }
    }

    private fun unitRoute(t: List<OText.Tok>, dev: Boolean): OReply? {
        var value = 0.0
        var from: String? = null
        var used = -1
        for (i in t.indices) {
            val n = numAt(t, i) ?: continue
            val u = t.getOrNull(i + n.second) ?: continue
            if (u.raw == "in" || u.raw == "to") continue
            val un = OUnits.unit(u.s) ?: continue
            value = n.first; from = un; used = i + n.second
            break
        }
        val f = from ?: return null
        var to: String? = null
        for (j in t.indices) {
            if (j == used) continue
            val x = t[j]
            if (x.raw == "in" || x.raw == "to") continue
            val un = OUnits.unit(x.s) ?: continue
            if (un != f) { to = un; break }
        }
        val dest = to ?: return null
        val txt = OUnits.convert(value, f, dest) ?: return null
        return say(dev, txt, txt)
    }

    // ------------------------------------------------------------------ small talk
    private fun funRoute(t: List<OText.Tok>, dev: Boolean): OReply? {
        if (has(t, K_COIN) && has(t, K_TOSS)) {
            return if (Random.nextBoolean()) say(dev, "Sikka: Heads (chit).", "सिक्का: चित।") else say(dev, "Sikka: Tails (pat).", "सिक्का: पट।")
        }
        if (has(t, K_DICE) && (has(t, K_ROLL) || t.size <= 2)) {
            val n = Random.nextInt(1, 7)
            return say(dev, "Pasa: $n", "पासा: $n")
        }
        if (has(t, K_THANKS) && t.size <= 4) return say(dev, "Koi baat nahi, Boss.", "कोई बात नहीं, बॉस।")
        if (has(t, K_HELLO) && t.size <= 2) return say(dev, "Namaste Boss, bataiye.", "नमस्ते बॉस, बताइए।")
        return null
    }

    // ------------------------------------------------------------------ entries saved for later (offline) - patterns match the Worker's parseQuickEntry
    private const val AMT = "(?:₹\\s*|rs\\.?\\s*)?(\\d[\\d,]*(?:\\.\\d+)?k?)(?![a-zA-Z\\d\\u0900-\\u097F])"
    private const val RUPEE = "(?:rupaye|rupay|rupees|rupee|rs|रुपये|रुपए)?"
    private val EXP_HEAD = Regex("^(?:kharcha|kharch|kharche|spent|spend|expense|खर्चा|खर्च|ख़र्च)\\s+(.+)$", I)
    private val EXP_LEAD = Regex("^" + AMT + "\\s*" + RUPEE + "\\s*(.*)$", I)
    private val EXP_TAIL = Regex("^(.*?)\\s+" + AMT + "\\s*" + RUPEE + "$", I)
    private val EXP_SENT = Regex("^(.*?)(?:\\s+(?:pe|par|mein|me|ka))?\\s+" + AMT + "\\s*" + RUPEE + "\\s*(?:kharch|kharcha|kharche|खर्च)\\s*(?:kiya|kiye|hua|hue|ho gaya)?$", I)
    private val TASK = Regex("^(?:task|todo|to-do|टास्क|kaam|काम)(?:\\s+(?:add|jodo|likho))?\\s+(.+)$", I)
    private val DONE_WORDS = Regex("^(?:ho gaya|ho gayi|done|kar liya)$", I)
    private val HABIT1 = Regex("^(?:habit|aadat|आदत)\\s+(.+?)(?:\\s+(?:ho gaya|ho gayi|done|kar liya|complete))?$", I)
    private val HABIT2 = Regex("^(.{2,40}?)\\s+(?:ho gaya|ho gayi|kar liya|done)$", I)
    private val HABIT_WORD = Regex("(?:^|\\s)(?:habit|aadat|आदत)(?=\\s|$)", I)
    private val NOTE = Regex("^(note|नोट|idea|आइडिया|vichar|विचार)\\s*(?:karo|likho|:|-)?\\s+(.+)$", I)
    private val MOOD = Regex("^(?:mood|मूड)\\s+([1-5])(?:\\s+(.+))?$", I)
    private val DIARY = Regex("^(?:diary|journal|डायरी)\\s+(.+)$", I)

    private val K_QWORDS = OText.k("list", "pending", "baaki", "baki", "sab", "all", "kitne", "kitna", "kitni", "kaun", "kaunse", "kya", "padho", "padh", "suno", "dekho", "check", "सब", "कितने", "क्या", "पढ़ो")

    /** "task dikhao", "note padho", "kaam kya hai": asking to SEE entries, not writing one. Must not be saved as a new entry. */
    private fun asksToSee(rest: String): Boolean {
        val tk = OText.tokens(rest)
        if (tk.isEmpty()) return false
        if (tk[0].s in K_SHOW || tk[0].s in K_QWORDS) return tk[0].s in K_SHOW || tk.size <= 3
        return tk.size <= 2 && tk.any { it.s in K_SHOW || it.s in K_QWORDS }
    }

    private fun amtOk(a: String): Boolean = a.replace(",", "").removeSuffix("k").removeSuffix("K").toDoubleOrNull()?.let { it > 0 } == true

    /** (kind, text) for something the Worker's quick-entry would accept, "habit_missing" when the habit name is not one Boss has, else null. */
    private fun quickKind(ctx: Context, s0: String): Pair<String, String>? {
        val s = OText.asciiDigits(s0).replace(Regex("[\\u0000-\\u001f\\u007f]"), " ").replace(Regex("\\s+"), " ").trim().trimEnd('.', '!', '।')
        if (s.length < 3) return null
        val e = EXP_HEAD.find(s)
        if (e != null) {
            val rest = e.groupValues[1]
            val lead = EXP_LEAD.find(rest)
            if (lead != null && amtOk(lead.groupValues[1])) return "kharcha" to s
            val tail = EXP_TAIL.find(rest)
            if (tail != null && amtOk(tail.groupValues[2])) return "kharcha" to s
            return null
        }
        val sent = EXP_SENT.find(s)
        if (sent != null && amtOk(sent.groupValues[2]) && sent.groupValues[1].trim().isNotEmpty()) return "kharcha" to s
        val task = TASK.find(s)
        if (task != null) return if (task.groupValues[1].length >= 2 && !DONE_WORDS.matches(task.groupValues[1].trim()) && !asksToSee(task.groupValues[1])) "task" to s else null
        val names = OfflineCache.habitNames(ctx)
        fun habitKnown(n: String) = names.any { it.equals(n.trim(), true) || it.lowercase().contains(n.trim().lowercase()) }
        val h1 = HABIT1.find(s)
        if (h1 != null && h1.groupValues[1].length >= 2 && asksToSee(h1.groupValues[1])) return null
        if (h1 != null && h1.groupValues[1].length >= 2) {
            val n = h1.groupValues[1]
            return if (names.isEmpty() || habitKnown(n)) "habit" to s else "habit_missing" to n
        }
        val note = NOTE.find(s)
        if (note != null && asksToSee(note.groupValues[2])) return null
        if (note != null) return (if (note.groupValues[1].lowercase() in setOf("idea", "आइडिया", "vichar", "विचार")) "idea" else "note") to s
        if (MOOD.matches(s)) return "diary" to s
        DIARY.find(s)?.let { if (asksToSee(it.groupValues[1])) return null }
        if (DIARY.matches(s)) return "diary" to s
        val h2 = HABIT2.find(s)
        if (h2 != null) {
            val raw = h2.groupValues[1]
            val named = HABIT_WORD.containsMatchIn(raw)
            val n = raw.replace(HABIT_WORD, " ").replace(Regex("\\s+"), " ").trim() // "paani habit ho gaya" -> the habit is "paani"
            if (n.length >= 2) {
                if (names.isNotEmpty() && habitKnown(n)) return "habit" to "habit $n ho gaya"
                if (named) return if (names.isEmpty()) "habit" to "habit $n ho gaya" else "habit_missing" to n // only when he said the word "habit"
            }
        }
        return null
    }

    private fun queued(ctx: Context, kind: String, fields: JSONObject, dev: Boolean, whatR: String, whatH: String): OReply {
        return if (OfflineQueue.add(ctx, kind, fields)) {
            val n = OfflineQueue.count(ctx)
            say(dev, "Likh liya: $whatR. Internet aate hi save ho jayega ($n pending).", "लिख लिया: $whatH। इंटरनेट आते ही सेव हो जाएगा।")
        } else say(dev, "Offline entries ki limit (300) poori ho gayi. Pehle net on karke sync karo.", "ऑफलाइन एंट्री की सीमा पूरी हो गई। पहले नेट ऑन करके सिंक करो।")
    }

    private fun quick(ctx: Context, s: String, t: List<OText.Tok>, dev: Boolean): OReply? {
        if (t.isEmpty()) return null
        // water: "2 glass paani piya", "do glass paani"
        val gi = t.indexOfFirst { it.s in K_GLASS }
        if (gi >= 0 && has(t, K_WATER) && !has(t, K_Q)) {
            val before = if (gi > 0) numAt(t, gi - 1) else null
            val n = before?.first?.toInt() ?: 1
            if ((before != null || has(t, K_DRANK)) && n in 1..20) return queued(ctx, "water", JSONObject().put("n", n), dev, "$n glass paani", "$n गिलास पानी")
        }
        // weight: "weight 73.5", "mera vajan 73 kg hai"
        if (has(t, K_WEIGHT) && !has(t, K_Q) && !has(t, K_BMI)) {
            val kg = t.mapNotNull { x -> if (DEC.matches(x.raw) || DIG3.matches(x.raw)) x.raw.toDouble() else null }.firstOrNull { it in 30.0..200.0 }
            if (kg != null) return queued(ctx, "weight", JSONObject().put("kg", kg), dev, "weight ${OMath.trim(kg, 1)} kg", "वज़न ${OMath.trim(kg, 1)} किलो")
        }
        val k = quickKind(ctx, s) ?: return null
        if (k.first == "habit_missing") return say(dev, "'${k.second}' naam ki habit meri list mein nahi hai, isliye likha nahi. Pehle net par bana lo.", "${k.second} नाम की आदत मेरी लिस्ट में नहीं है, इसलिए नहीं लिखा।")
        val text = (if (k.first == "habit" && k.second.startsWith("habit ")) k.second else OText.asciiDigits(s)).replace(Regex("\\s+"), " ").trim().take(300)
        val label = when (k.first) { "kharcha" -> "kharcha"; "task" -> "task"; "habit" -> "habit"; "idea" -> "idea"; "note" -> "note"; else -> "diary" }
        return queued(ctx, "say", JSONObject().put("text", text), dev, "$label - ${text.take(50)}", text.take(50))
    }

    // ------------------------------------------------------------------ reading the cached copy
    private fun age(ts: Long): String {
        val m = (System.currentTimeMillis() - ts) / 60_000
        val a = if (m < 1) "abhi ki" else if (m < 90) "$m minute purani" else "${m / 60} ghante purani"
        return "($a copy)"
    }

    private fun dueLabel(due: String, today: LocalDate): String {
        if (due.isEmpty()) return ""
        val d = try { LocalDate.parse(due) } catch (e: Exception) { return "" }
        val diff = ChronoUnit.DAYS.between(today, d).toInt()
        return when { diff < 0 -> "OVERDUE ${-diff} din"; diff == 0 -> "aaj"; diff == 1 -> "kal"; else -> due }
    }

    private fun cached(ctx: Context, t: List<OText.Tok>, dev: Boolean): OReply? {
        if (t.isEmpty()) return null
        val asks = has(t, K_SHOW) || has(t, K_Q) || has(t, K_LIST)
        val wantTasks = has(t, K_TASK) && asks
        val wantRem = has(t, K_REMS) && asks
        val wantPlan = has(t, K_PLAN) && asks
        val wantSpend = has(t, K_SPEND) && (has(t, K_Q) || has(t, K_SHOW) || has(t, K_TOTAL))
        val wantHabit = has(t, K_HABIT) && asks
        if (!wantTasks && !wantRem && !wantPlan && !wantSpend && !wantHabit) return null
        if (DeviceState.locked(ctx)) return say(dev, "Phone lock hai. Unlock karke dobara poochho.", "फ़ोन लॉक है। अनलॉक करके दोबारा पूछो।")
        val c = OfflineCache.read(ctx) ?: return say(dev, "Offline copy abhi bani nahi hai. Ek baar net par app kholo (phone unlock rakhna), phir ye bina net ke bhi padh sakti hoon.", "ऑफलाइन कॉपी अभी बनी नहीं है। एक बार नेट पर ऐप खोलो।")
        val today = nowProvider().toLocalDate()
        val ag = age(c.optLong("ts"))
        val out = ArrayList<String>()

        val tasks = c.optJSONArray("tasks")
        val rems = c.optJSONArray("reminders")
        val habits = c.optJSONArray("habits")
        val bds = c.optJSONArray("birthdays")
        val sp = c.optJSONObject("spend")

        fun taskLines(onlyDue: Boolean): List<String> {
            val l = ArrayList<String>()
            if (tasks != null) for (i in 0 until tasks.length()) {
                val x = tasks.getJSONObject(i)
                val due = x.optString("due")
                if (onlyDue && due.isNotEmpty() && try { LocalDate.parse(due).isAfter(today) } catch (e: Exception) { false }) continue
                val dl = dueLabel(due, today)
                l.add("- " + x.optString("title") + (if (dl.isNotEmpty()) " ($dl)" else ""))
                if (l.size >= 8) break
            }
            return l
        }
        fun remLines(): List<String> {
            val l = ArrayList<String>()
            if (rems != null) for (i in 0 until minOf(rems.length(), 8)) { val x = rems.getJSONObject(i); l.add("- " + x.optString("due") + ": " + x.optString("text")) }
            return l
        }
        fun habitLines(pendingOnly: Boolean): List<String> {
            val l = ArrayList<String>()
            if (habits != null) for (i in 0 until habits.length()) {
                val x = habits.getJSONObject(i)
                if (pendingOnly && x.optBoolean("done")) continue
                l.add("- " + x.optString("name") + (if (x.optInt("streak") > 0) " (streak ${x.optInt("streak")})" else "") + (if (x.optBoolean("done")) " - aaj ho gayi" else ""))
            }
            return l
        }

        if (wantPlan) {
            out.add("Aaj ka plan $ag")
            val r = remLines(); if (r.isNotEmpty()) out.add("Reminders:\n" + r.joinToString("\n"))
            val tk = taskLines(true); if (tk.isNotEmpty()) out.add("Tasks:\n" + tk.joinToString("\n"))
            val h = habitLines(true); if (h.isNotEmpty()) out.add("Habits baaki:\n" + h.joinToString("\n"))
            if (bds != null) for (i in 0 until bds.length()) { val b = bds.getJSONObject(i); if (b.optInt("days") <= 1) out.add("Janamdin: ${b.optString("name")} (${if (b.optInt("days") == 0) "aaj" else "kal"})") }
            if (out.size == 1) out.add("Aaj ke liye kuch likha nahi hai.")
        } else {
            if (wantTasks) { val tk = taskLines(false); out.add(if (tk.isEmpty()) "Koi pending task nahi $ag." else "Tasks $ag:\n" + tk.joinToString("\n")) }
            if (wantRem) { val r = remLines(); out.add(if (r.isEmpty()) "Koi pending reminder nahi $ag." else "Reminders $ag:\n" + r.joinToString("\n")) }
            if (wantHabit) { val h = habitLines(false); out.add(if (h.isEmpty()) "Koi habit nahi $ag." else "Habits $ag:\n" + h.joinToString("\n")) }
            if (wantSpend) {
                if (sp == null) out.add("Kharcha ka data cache mein nahi hai.")
                else {
                    val budget = sp.optDouble("budget", 0.0)
                    out.add("Aaj ka kharcha ${OMath.rs(sp.optDouble("today", 0.0))}, is mahine ${OMath.rs(sp.optDouble("month", 0.0))}" +
                        (if (budget > 0) ", budget ${OMath.rs(budget)}" else "") + " $ag.")
                }
            }
        }
        val txt = out.joinToString("\n\n")
        return say(dev, txt, txt)
    }
}
