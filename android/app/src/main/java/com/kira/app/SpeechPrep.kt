package com.kira.app

/**
 * v5.12: text preparation for KIRA's own voice (Kokoro). Pure logic, no Android classes.
 *  - numbers become words (the model reads "1500" badly), in Hindi or English, Indian style (lakh, crore)
 *  - short forms such as NSE / SIP / UPI are spelled out, the name KIRA is said the way it is meant
 *  - long answers are cut into short pieces so the first words come out quickly and every piece is made while the one before is playing
 */
object SpeechPrep {
    private val HI = arrayOf(
        "शून्य", "एक", "दो", "तीन", "चार", "पाँच", "छह", "सात", "आठ", "नौ",
        "दस", "ग्यारह", "बारह", "तेरह", "चौदह", "पंद्रह", "सोलह", "सत्रह", "अठारह", "उन्नीस",
        "बीस", "इक्कीस", "बाईस", "तेईस", "चौबीस", "पच्चीस", "छब्बीस", "सत्ताईस", "अट्ठाईस", "उनतीस",
        "तीस", "इकतीस", "बत्तीस", "तैंतीस", "चौंतीस", "पैंतीस", "छत्तीस", "सैंतीस", "अड़तीस", "उनतालीस",
        "चालीस", "इकतालीस", "बयालीस", "तैंतालीस", "चौवालीस", "पैंतालीस", "छियालीस", "सैंतालीस", "अड़तालीस", "उनचास",
        "पचास", "इक्यावन", "बावन", "तिरेपन", "चौवन", "पचपन", "छप्पन", "सत्तावन", "अट्ठावन", "उनसठ",
        "साठ", "इकसठ", "बासठ", "तिरेसठ", "चौंसठ", "पैंसठ", "छियासठ", "सड़सठ", "अड़सठ", "उनहत्तर",
        "सत्तर", "इकहत्तर", "बहत्तर", "तिहत्तर", "चौहत्तर", "पचहत्तर", "छिहत्तर", "सतहत्तर", "अठहत्तर", "उन्यासी",
        "अस्सी", "इक्यासी", "बयासी", "तिरासी", "चौरासी", "पचासी", "छियासी", "सत्तासी", "अट्ठासी", "नवासी",
        "नब्बे", "इक्यानवे", "बानवे", "तिरानवे", "चौरानवे", "पचानवे", "छियानवे", "सत्तानवे", "अट्ठानवे", "निन्यानवे",
    )
    private val EN1 = arrayOf(
        "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
        "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
    )
    private val EN10 = arrayOf("", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety")

    fun hindiWords(n: Long): String {
        if (n < 100) return HI[n.toInt()]
        val p = ArrayList<String>()
        var r = n
        val cr = r / 10_000_000; r %= 10_000_000
        val lk = r / 100_000; r %= 100_000
        val th = r / 1000; r %= 1000
        val hu = r / 100; r %= 100
        if (cr > 0) p.add(hindiWords(cr) + " करोड़")
        if (lk > 0) p.add(HI[lk.toInt()] + " लाख")
        if (th > 0) p.add(HI[th.toInt()] + " हज़ार")
        if (hu > 0) p.add(HI[hu.toInt()] + " सौ")
        if (r > 0) p.add(HI[r.toInt()])
        return p.joinToString(" ")
    }

    fun englishWords(n: Long): String {
        if (n < 20) return EN1[n.toInt()]
        if (n < 100) return EN10[(n / 10).toInt()] + (if (n % 10 > 0) " " + EN1[(n % 10).toInt()] else "")
        val p = ArrayList<String>()
        var r = n
        val cr = r / 10_000_000; r %= 10_000_000
        val lk = r / 100_000; r %= 100_000
        val th = r / 1000; r %= 1000
        val hu = r / 100; r %= 100
        if (cr > 0) p.add(englishWords(cr) + " crore")
        if (lk > 0) p.add(englishWords(lk) + " lakh")
        if (th > 0) p.add(englishWords(th) + " thousand")
        if (hu > 0) p.add(englishWords(hu) + " hundred")
        if (r > 0) p.add(englishWords(r))
        return p.joinToString(" ")
    }

    private fun digit(c: Char, hindi: Boolean): String = if (hindi) HI[c - '0'] else EN1[c - '0']
    private fun digits(s: String, hindi: Boolean) = s.map { digit(it, hindi) }.joinToString(" ")

    private val TIME = Regex("(?<![\\d:])([01]?\\d|2[0-3]):([0-5]\\d)(?![\\d:])")
    private val NUM = Regex("(?<![\\p{L}\\d.])(\\d+)(?:\\.(\\d+))?(?![\\p{L}\\d])")

    // a code after OTP / code / PIN is read digit by digit
    private val CODE = Regex("(?i)(O T P|OTP|code|pin|कोड|ओटीपी|पिन)([^\\d\\n]{0,12}?)(\\d{4,8})(?!\\d)")

    /** Every number in the text, written out as words. */
    fun numbers(text: String, hindi: Boolean): String {
        var s = CODE.replace(text) { m -> m.groupValues[1] + m.groupValues[2] + digits(m.groupValues[3], hindi) }
        s = TIME.replace(s) { m ->
            val h = m.groupValues[1].toLong(); val mi = m.groupValues[2].toLong()
            if (hindi) (if (mi == 0L) hindiWords(h) + " बजे" else hindiWords(h) + " बजकर " + hindiWords(mi) + " मिनट")
            else (if (mi == 0L) englishWords(h) + " o'clock" else englishWords(h) + " " + (if (mi < 10) "oh " else "") + englishWords(mi))
        }
        s = NUM.replace(s) { m ->
            val whole = m.groupValues[1]; val frac = m.groupValues[2]
            // very long numbers (phone, OTP, card) or ones with a leading zero are read digit by digit
            val w = if (whole.length > 9 || (whole.length > 1 && whole.startsWith("0"))) digits(whole, hindi)
            else (if (hindi) hindiWords(whole.toLong()) else englishWords(whole.toLong()))
            if (frac.isEmpty()) w else w + (if (hindi) " दशमलव " else " point ") + digits(frac, hindi)
        }
        return s
    }

    private val SPELL = Regex("\\b(NSE|BSE|SIP|UPI|ETF|IPO|EMI|GST|API|APK|USD|INR|FII|DII|PAN|OTP|SMS|URL|GPS|PDF|CPU|AI)\\b")
    private val NAME = Regex("\\b(?:KIRA|Kira)\\b")

    /** Everything done to one sentence before the voice says it. */
    fun forVoice(text: String, hindi: Boolean): String {
        var s = SpokenText.clean(text, hindi)
        s = SPELL.replace(s) { it.value.toCharArray().joinToString(" ") }
        s = NAME.replace(s, if (hindi) "किरा" else "Keera")
        return numbers(s, hindi).replace(Regex("\\s+"), " ").trim()
    }

    private val END = Regex("(?<=[।.!?])\\s+|\\n+")

    private fun cutAt(s: String, max: Int): Int {
        for (i in max downTo max / 2) if (s[i - 1] in ",;:—–") return i
        for (i in max downTo max / 2) if (s[i - 1] == ' ') return i
        return max
    }

    /** Pieces of at most [max] letters: sentences first, long sentences at a comma or a space. Tiny pieces are joined to the one before. */
    fun chunks(text: String, max: Int = 110): List<String> {
        val out = ArrayList<String>()
        for (sent in END.split(text).map { it.trim() }.filter { it.isNotEmpty() }) {
            var rest = sent
            while (rest.length > max) { val c = cutAt(rest, max); out.add(rest.substring(0, c).trim()); rest = rest.substring(c).trim() }
            if (rest.isEmpty()) continue
            if (out.isNotEmpty() && (out.last().length < 12 || rest.length < 8) && out.last().length + 1 + rest.length <= max) out[out.lastIndex] = out.last() + " " + rest
            else out.add(rest)
        }
        return out
    }
}
