package com.kira.app

import java.text.Normalizer

/**
 * Text helpers for the offline brain. No Android classes in this file, so it can be tested on a computer (scripts/offline-test.sh).
 *
 * Why "skeletons": a speech recogniser (or Boss typing fast) spells the same word many ways: "alarm / alaram / अलार्म / अलारम",
 * "torch / tourch / टॉर्च / टार्च". Both the words we look for and the words Boss says go through skel(), so those spellings meet.
 */
object OText {
    private const val DEVA_DIGITS = "०१२३४५६७८९"

    fun asciiDigits(s: String): String {
        val b = StringBuilder(s.length)
        for (ch in s) { val i = DEVA_DIGITS.indexOf(ch); b.append(if (i >= 0) ('0' + i) else ch) }
        return b.toString()
    }

    fun hasDevanagari(s: String) = s.any { it in '\u0900'..'\u097F' }

    private val NASAL_HALANT = Regex("[\u0928\u092E]\u094D(?=[\u0915-\u0939])")

    /** One word -> spelling-independent form. Works for Roman and Devanagari. */
    fun skel(word: String): String {
        val w = Normalizer.normalize(word.lowercase(), Normalizer.Form.NFD)
        if (hasDevanagari(w)) {
            val b = StringBuilder(w.length)
            for (ch in w) when (ch) {
                '\u093C' -> {}                                  // nukta: ज़ -> ज
                '\u0901' -> b.append('\u0902')                  // chandrabindu -> anusvara
                '\u0949', '\u093E' -> b.append('\u093E')        // ॉ / ा
                '\u0945' -> b.append('\u0947')                  // ॅ -> े
                '\u0940' -> b.append('\u093F')                  // ी -> ि
                '\u0942' -> b.append('\u0941')                  // ू -> ु
                '\u0908' -> b.append('\u0907')                  // ई -> इ
                '\u090A' -> b.append('\u0909')                  // ऊ -> उ
                '\u0911' -> b.append('\u0906')                  // ऑ -> आ
                '\u0933' -> b.append('\u0932')                  // ळ -> ल
                else -> b.append(ch)
            }
            return NASAL_HALANT.replace(b.toString(), "\u0902") // बन्द -> बंद
        }
        val b = StringBuilder(w.length)
        for (ch in w) {
            if (ch == '\'' || ch == '’') continue
            val c = if (ch == 'w') 'v' else ch                   // wifi / vifi
            if (b.isNotEmpty() && b[b.length - 1] == c && c.isLetter()) continue // laaga -> laga
            b.append(c)
        }
        return b.toString()
    }

    class Tok(val raw: String, val s: String) { override fun toString() = raw }

    private val PUNCT_JOIN = Regex("(?<=\\d),(?=\\d{3}(?!\\d))")
    private val AMPM = Regex("\\b([ap])\\.\\s?m\\.?")
    private val DIGIT_LETTER = Regex("(?<=\\d)(?=[a-z\\u0900-\\u097F])")
    private val WORD = Regex("[\\p{L}\\p{M}\\p{N}]+(?:[:./][\\p{N}]+)*|[+*/×÷^=-]")
    private val CTRL_CHARS = Regex("[\\u0000-\\u001f\\u007f]")
    private val SPACES = Regex("\\s+")

    /** Lower-cases, turns Devanagari digits into 0-9, makes "p.m." into "pm", "%" into " percent ", "₹" into " rs ". */
    fun prep(input: String): String {
        var s = asciiDigits(input).lowercase()
        s = AMPM.replace(s) { it.groupValues[1] + "m" }
        s = PUNCT_JOIN.replace(s, "")
        s = s.replace("o'clock", "oclock").replace("o’clock", "oclock")
        s = s.replace("%", " percent ").replace("₹", " rs ").replace("&", " and ")
        s = DIGIT_LETTER.replace(s, " ")                       // "6pm" -> "6 pm", "5km" -> "5 km", "5बजे" -> "5 बजे"
        return s.replace(CTRL_CHARS, " ").replace(SPACES, " ").trim()
    }

    fun tokens(input: String): List<Tok> =
        WORD.findAll(prep(input)).map { Tok(it.value, skel(it.value)) }.toList()

    /** Words to look for, already in skeleton form. */
    fun k(vararg words: String): Set<String> = words.map { skel(it) }.toSet()

    // ---- phonetic key (matches "राहुल" with "Rahul", "फ्लिपकार्ट" with "Flipkart"). Consonant skeleton only; vowels do not matter.
    private val DEVA_CONS: Map<Char, String> = buildMap {
        for ((c, v) in listOf('क' to "k", 'ख' to "k", 'ग' to "g", 'घ' to "g", 'ङ' to "n", 'च' to "c", 'छ' to "c", 'ज' to "j", 'झ' to "j", 'ञ' to "n",
            'ट' to "t", 'ठ' to "t", 'ड' to "d", 'ढ' to "d", 'ण' to "n", 'त' to "t", 'थ' to "t", 'द' to "d", 'ध' to "d", 'न' to "n",
            'प' to "p", 'फ' to "f", 'ब' to "b", 'भ' to "b", 'म' to "m", 'र' to "r", 'ल' to "l", 'व' to "v", 'श' to "s", 'ष' to "s", 'स' to "s",
            '\u095C' to "d", '\u095D' to "d", '\u0958' to "k", '\u0959' to "k", '\u095A' to "g", '\u095B' to "j", '\u095E' to "f", 'ं' to "n", 'ँ' to "n")) put(c, v)
    }

    fun phon(input: String): String {
        val src = Normalizer.normalize(input.lowercase(), Normalizer.Form.NFC)
        val sb = StringBuilder()
        var i = 0
        while (i < src.length) {
            val ch = src[i]
            when {
                ch == 'क' && i + 2 < src.length && src[i + 1] == '\u094D' && src[i + 2] == 'ष' -> { sb.append("ks"); i += 3; continue }
                ch == 'ज' && i + 2 < src.length && src[i + 1] == '\u094D' && src[i + 2] == 'ञ' -> { sb.append("gn"); i += 3; continue }
                DEVA_CONS.containsKey(ch) -> sb.append(DEVA_CONS[ch])
                ch in 'a'..'z' -> sb.append(ch)
                ch == ' ' -> sb.append(' ')
            }
            i++
        }
        var s = sb.toString()
        for ((a, b) in listOf("chh" to "c", "ch" to "c", "sh" to "s", "ph" to "f", "kh" to "k", "gh" to "g", "th" to "t", "dh" to "d", "bh" to "b", "jh" to "j",
            "ck" to "k", "q" to "k", "x" to "ks", "w" to "v", "z" to "j")) s = s.replace(a, b)
        // vowels (and h, y) carry no weight: "rahul" and "राहुल" both become "rl"
        val out = StringBuilder()
        for (ch in s) {
            if (ch == ' ') { if (out.isNotEmpty() && out.last() != ' ') out.append(' '); continue }
            if (ch in "aeiouyh") continue
            if (out.isNotEmpty() && out.last() == ch) continue
            out.append(ch)
        }
        return out.toString().trim()
    }

    /** Edit distance, used for tiny typos only. */
    fun dist(a: String, b: String): Int {
        if (a == b) return 0
        val d = IntArray(b.length + 1) { it }
        for (i in 1..a.length) {
            var prev = d[0]; d[0] = i
            for (j in 1..b.length) {
                val t = d[j]
                d[j] = minOf(d[j] + 1, d[j - 1] + 1, prev + if (a[i - 1] == b[j - 1]) 0 else 1)
                prev = t
            }
        }
        return d[b.length]
    }

    // Family words have one consonant ("मम्मी" -> "m"), too little for the phonetic key, so both sides are first spelled out the same way.
    private val KIN: Map<String, String> = buildMap {
        fun add(canon: String, vararg ws: String) { for (w in ws) put(skel(w), canon) }
        add("kin_mom", "mummy", "mumma", "mom", "mama", "maa", "mother", "mata", "मम्मी", "मां", "माँ", "मॉम", "माता", "मम्मा", "मा")
        add("kin_dad", "papa", "pappa", "dad", "daddy", "father", "pita", "पापा", "डैड", "पिता", "पिताजी", "पापाजी")
        add("kin_bro", "bhai", "bhaiya", "bhaiyya", "brother", "bro", "भाई", "भैया")
        add("kin_sis", "didi", "behen", "behan", "bahan", "sister", "sis", "दीदी", "बहन", "बहिन")
        add("kin_wife", "biwi", "wife", "patni", "बीवी", "पत्नी")
        add("kin_home", "ghar", "home", "घर")
    }

    private fun plainKin(s: String): String = s.split(' ').filter { it.isNotEmpty() }.joinToString(" ") { KIN[skel(it)] ?: it }

    /** 0 = no match, 3 = same word, 2 = same sound, 1 = one letter off. For names and app labels. */
    fun nameScore(query: String, candidate: String): Int {
        val q = plainKin(query.trim().lowercase()); val c = plainKin(candidate.trim().lowercase())
        if (q.isEmpty() || c.isEmpty()) return 0
        if (q == c) return 4
        val qw = q.split(' ').filter { it.isNotEmpty() }; val cw = c.split(' ').filter { it.isNotEmpty() }
        if (qw.all { w -> cw.any { it == w } }) return 3
        val pq = phon(q).replace(" ", ""); val pc = phon(c).replace(" ", "")
        if (pq.length >= 2 && pq == pc) return 2
        val pcw = cw.map { phon(it) }
        if (qw.all { w -> val pw = phon(w); pw.length >= 2 && pcw.any { it == pw } }) return 2
        if (pq.length >= 4 && dist(pq, pc) <= 1) return 1
        return 0
    }
}

/** Number words: digits, Hindi (Devanagari), Hinglish (Roman) and English, 0..99, plus the "sava / saade / paune / dedh / dhai" family. */
object Nums {
    private val H99 = ("शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस " +
        "तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास " +
        "इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर " +
        "छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पंचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे").split(' ')

    /** Roman spellings, value -> alternatives. Only what people really say. */
    private val ROMAN: Map<Int, List<String>> = mapOf(
        0 to listOf("zero", "shunya", "sifar"), 1 to listOf("ek", "one"), 2 to listOf("do", "two"), 3 to listOf("teen", "tin", "three"),
        4 to listOf("char", "chaar", "four"), 5 to listOf("paanch", "panch", "five"), 6 to listOf("chhe", "chhah", "chah", "che", "chhey", "chheh", "six"),
        7 to listOf("saat", "sat", "seven"), 8 to listOf("aath", "aat", "eight"), 9 to listOf("nau", "no", "nine"), 10 to listOf("das", "dus", "ten"),
        11 to listOf("gyarah", "gyaarah", "eleven"), 12 to listOf("barah", "baarah", "twelve"), 13 to listOf("terah", "thirteen"), 14 to listOf("chaudah", "fourteen"),
        15 to listOf("pandrah", "fifteen"), 16 to listOf("solah", "sixteen"), 17 to listOf("satrah", "seventeen"), 18 to listOf("atharah", "eighteen"),
        19 to listOf("unnis", "nineteen"), 20 to listOf("bees", "twenty"), 21 to listOf("ikkis"), 22 to listOf("baais", "bais"), 23 to listOf("teis"),
        24 to listOf("chaubis"), 25 to listOf("pachchis", "pachis", "pachees"), 26 to listOf("chhabbis", "chhabis"), 27 to listOf("sattais"), 28 to listOf("atthais"),
        29 to listOf("unatis", "unnatis"), 30 to listOf("tees", "tis", "thirty"), 31 to listOf("iktis"), 32 to listOf("battis"), 33 to listOf("taintis", "taitis"),
        34 to listOf("chauntis"), 35 to listOf("paintis"), 36 to listOf("chhattis"), 37 to listOf("saintis"), 38 to listOf("adtis"), 39 to listOf("untalis"),
        40 to listOf("chalis", "forty"), 41 to listOf("iktalis"), 42 to listOf("bayalis"), 43 to listOf("taitalis", "taintalis"), 44 to listOf("chauvalis", "chavalis"),
        45 to listOf("paitalis", "paintalis"), 46 to listOf("chhiyalis"), 47 to listOf("saintalis", "saitalis"), 48 to listOf("adtalis"), 49 to listOf("unchas"),
        50 to listOf("pachas", "fifty"), 51 to listOf("ikyavan"), 52 to listOf("bavan"), 53 to listOf("tirpan"), 54 to listOf("chauvan"), 55 to listOf("pachpan"),
        56 to listOf("chhappan"), 57 to listOf("sattavan"), 58 to listOf("atthavan"), 59 to listOf("unsath"), 60 to listOf("saath", "sath", "sixty"),
    )

    private val BY_SKEL: Map<String, Int> = buildMap {
        for ((i, w) in H99.withIndex()) put(OText.skel(w), i)
        for ((v, ws) in ROMAN) for (w in ws) putIfAbsent(OText.skel(w), v)
        // NOTE: skel("teen") == skel("ten"), so Roman "teen" (3) owns that key; English "ten" is matched by its raw spelling in at().
    }

    private val EN_TENS = mapOf("twenty" to 20, "thirty" to 30, "forty" to 40, "fifty" to 50, "sixty" to 60)
    private val EN_UNITS = mapOf("one" to 1, "two" to 2, "three" to 3, "four" to 4, "five" to 5, "six" to 6, "seven" to 7, "eight" to 8, "nine" to 9)

    /** Fractions Hindi uses on their own: half, one-and-a-half, two-and-a-half. */
    val FRACTION: Map<String, Double> = mapOf(
        OText.skel("aadha") to 0.5, OText.skel("aadhe") to 0.5, OText.skel("adha") to 0.5, OText.skel("आधा") to 0.5, OText.skel("आधे") to 0.5, OText.skel("half") to 0.5,
        OText.skel("dedh") to 1.5, OText.skel("derh") to 1.5, OText.skel("डेढ़") to 1.5, OText.skel("डेढ") to 1.5,
        OText.skel("dhai") to 2.5, OText.skel("dhaai") to 2.5, OText.skel("ढाई") to 2.5,
    )
    /** "sava 6" = 6.25, "saade 6" = 6.5, "paune 7" = 6.75 (offset added to the number that follows). */
    val OFFSET: Map<String, Double> = mapOf(
        OText.skel("sava") to 0.25, OText.skel("sawa") to 0.25, OText.skel("सवा") to 0.25,
        OText.skel("saade") to 0.5, OText.skel("sade") to 0.5, OText.skel("saadhe") to 0.5, OText.skel("साढ़े") to 0.5, OText.skel("साड़े") to 0.5, OText.skel("साढे") to 0.5,
        OText.skel("paune") to -0.25, OText.skel("pone") to -0.25, OText.skel("पौने") to -0.25, OText.skel("पौन") to -0.25,
    )

    private val DIGITS = Regex("^\\d{1,6}$")

    /** Number starting at token i: (value, how many tokens it used). Handles "25", "pachchis", "पच्चीस", "twenty five". */
    fun at(toks: List<OText.Tok>, i: Int): Pair<Int, Int>? {
        if (i >= toks.size) return null
        val t = toks[i]
        if (DIGITS.matches(t.raw)) return t.raw.toInt() to 1
        val raw = t.raw
        val tens = EN_TENS[raw]
        if (tens != null) {
            val u = if (i + 1 < toks.size) EN_UNITS[toks[i + 1].raw] else null
            return if (u != null) (tens + u) to 2 else tens to 1
        }
        if (raw.equals("ten", ignoreCase = true)) return 10 to 1
        val v = BY_SKEL[t.s] ?: return null
        // "do" / "no" / "tis" etc. are also ordinary words; callers decide whether a bare number is plausible in context.
        return v to 1
    }

    fun isNumberWord(t: OText.Tok): Boolean = DIGITS.matches(t.raw) || BY_SKEL.containsKey(t.s) || EN_TENS.containsKey(t.raw)

    // ---- numbers out: Hindi words (Indian system) for the spoken reply
    fun hindiWords(n: Long): String {
        if (n == 0L) return H99[0]
        val parts = ArrayList<String>()
        var x = n
        for ((div, name) in listOf(10_000_000L to "करोड़", 100_000L to "लाख", 1000L to "हज़ार", 100L to "सौ")) {
            val q = x / div
            if (q > 0) { parts.add((if (div == 10_000_000L && q >= 100) hindiWords(q) else H99[q.toInt()]) + " " + name); x %= div }
        }
        if (x > 0) parts.add(H99[x.toInt()])
        return parts.joinToString(" ")
    }

    fun hindi99(n: Int): String = H99[n.coerceIn(0, 99)]
}
