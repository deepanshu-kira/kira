package com.kira.app

import java.time.DayOfWeek
import java.time.ZonedDateTime
import java.time.temporal.ChronoUnit
import kotlin.math.floor

/**
 * Understands the times people actually say, in Hinglish, Hindi and English:
 * "10 minute baad", "डेढ़ घंटे", "subah 6 baje", "shaam ko saade paanch baje", "kal 7:30", "6 pm", "half past six", "roz raat 10 baje".
 * No Android classes: tested on a computer.
 */
object OTime {
    private val SEC = OText.k("sec", "secs", "second", "seconds", "sekand", "sekend", "सेकंड", "सेकेंड", "सेकण्ड")
    private val MIN = OText.k("min", "mins", "minute", "minutes", "minit", "मिनट", "मिनिट", "mint")
    private val HOUR = OText.k("ghanta", "ghante", "ghantey", "ghnta", "घंटा", "घंटे", "घण्टा", "घण्टे", "hour", "hours", "hr", "hrs", "ghanti")
    private val BAJE = OText.k("baje", "bajey", "बजे", "bje", "oclock", "bajkar", "bajke", "बजकर", "बजके", "bajakar")
    private val BAJKAR = OText.k("bajkar", "bajke", "बजकर", "बजके", "bajakar")
    private val AFTER = OText.k("baad", "बाद", "later", "after", "mein", "me", "में", "bad", "within", "in")
    private val AAJ = OText.k("aaj", "आज", "today", "aj")
    private val KAL = OText.k("kal", "कल", "tomorrow", "tmrw", "tomorow", "kl")
    private val PARSO = OText.k("parso", "parson", "परसों", "परसो")
    private val TONIGHT = OText.k("tonight")
    private val MORNING = OText.k("subah", "subha", "सुबह", "सवेरे", "savere", "morning", "subeh", "sabah")
    private val NOON = OText.k("dopahar", "dophar", "दोपहर", "afternoon", "dupahar", "dopaher")
    private val EVENING = OText.k("shaam", "sham", "शाम", "evening", "saam", "sandhya")
    private val NIGHT = OText.k("raat", "rat", "रात", "night", "raatri")
    private val DAILY = OText.k("roz", "rojana", "रोज़", "रोज", "रोजाना", "everyday", "daily", "pratidin", "प्रतिदिन", "rozana")
    private val HAR = OText.k("har", "हर", "every", "each")
    private val DOW: Map<String, Int> = buildMap {
        // 0 = Sunday ... 6 = Saturday (same numbering as the Worker)
        val names = listOf(
            0 to listOf("sunday", "sun", "ravivar", "itwar", "ravivaar", "रविवार", "इतवार", "रवि"),
            1 to listOf("monday", "mon", "somvar", "somwar", "somvaar", "सोमवार"),
            2 to listOf("tuesday", "tue", "tues", "mangalvar", "mangalwar", "मंगलवार"),
            3 to listOf("wednesday", "wed", "budhvar", "budhwar", "बुधवार"),
            4 to listOf("thursday", "thu", "thur", "thurs", "guruvar", "guruwar", "veervar", "brihaspativar", "गुरुवार", "वीरवार", "बृहस्पतिवार", "गुरूवार"),
            5 to listOf("friday", "fri", "shukravar", "shukrawar", "शुक्रवार"),
            6 to listOf("saturday", "sat", "shanivar", "shaniwar", "शनिवार", "शनिचर"),
        )
        for ((d, l) in names) for (n in l) put(OText.skel(n), d)
    }
    private val COLON = Regex("^(\\d{1,2}):(\\d{2})$")
    /** "alarm laga do" / "ek alarm lagao": here "do" and "ek" are ordinary words, not 2 o'clock and 1 o'clock ("do baje" is handled by the baje rule). */
    private val NOT_BARE_HOUR = setOf("do", "दो", "ek", "एक", "no")

    class Clock(val hour: Int, val minute: Int, val used: Set<Int>)
    class Dur(val seconds: Long, val used: Set<Int>)

    /** Where a spoken time points. `at` is the moment, `repeatMask` has bit 0 = Sunday ... bit 6 = Saturday. */
    class When(val at: ZonedDateTime, val relative: Boolean, val repeatMask: Int, val hour: Int, val minute: Int, val used: Set<Int>, val past: Boolean = false, val ambiguous: Boolean = false)

    private fun isBaje(t: OText.Tok) = t.s in BAJE
    private fun isUnit(t: OText.Tok) = t.s in SEC || t.s in MIN || t.s in HOUR

    /** (value, first token index) of a number whose last token is at index j. Handles "twenty five". */
    private fun numberEndingAt(t: List<OText.Tok>, j: Int): Pair<Int, Int>? {
        if (j < 0 || j >= t.size) return null
        if (j >= 1) {
            val a = Nums.at(t, j - 1)
            if (a != null && a.second == 2) return a.first to (j - 1)
        }
        val one = Nums.at(t, j) ?: return null
        return if (one.second == 1) one.first to j else null
    }

    // ---------------------------------------------------------------- durations
    fun findDuration(t: List<OText.Tok>, skip: Set<Int> = emptySet()): Dur? {
        var total = 0.0
        val used = HashSet<Int>()
        var i = 0
        while (i < t.size) {
            val tk = t[i]
            val unitSecs = when { tk.s in SEC -> 1.0; tk.s in MIN -> 60.0; tk.s in HOUR -> 3600.0; else -> 0.0 }
            if (unitSecs == 0.0 || i in skip || i == 0) { i++; continue }
            var qty: Double? = null
            val qUsed = ArrayList<Int>()
            val prev = t[i - 1]
            val frac = Nums.FRACTION[prev.s]
            if (frac != null) { qty = frac; qUsed.add(i - 1) }
            else {
                val n = numberEndingAt(t, i - 1)
                if (n != null && (i - 1) !in skip) {
                    qty = n.first.toDouble()
                    for (x in n.second until i) qUsed.add(x)
                    val off = if (n.second - 1 >= 0) Nums.OFFSET[t[n.second - 1].s] else null
                    if (off != null) { qty = qty + off; qUsed.add(n.second - 1) }
                } else if (prev.raw.matches(Regex("^\\d+\\.\\d+$"))) { qty = prev.raw.toDouble(); qUsed.add(i - 1) }
            }
            if (qty == null) { i++; continue }
            total += qty * unitSecs
            used.add(i); used.addAll(qUsed)
            i++
        }
        return if (used.isEmpty()) null else Dur(Math.round(total), used)
    }

    // ---------------------------------------------------------------- clock times
    fun findClock(t: List<OText.Tok>, lenient: Boolean): Clock? {
        // 7:30
        for (i in t.indices) {
            val m = COLON.find(t[i].raw) ?: continue
            val h = m.groupValues[1].toInt(); val mi = m.groupValues[2].toInt()
            if (h in 0..24 && mi in 0..59) {
                val used = hashSetOf(i); if (i + 1 < t.size && isBaje(t[i + 1])) used.add(i + 1)
                return Clock(h % 24, mi, used)
            }
        }
        // half past six / quarter to seven / ten past five
        for (i in 1 until t.size - 1) {
            val w = t[i].raw
            if (w != "past" && w != "to") continue
            val next = Nums.at(t, i + 1) ?: continue
            if (next.first !in 1..12) continue
            val prev = t[i - 1].raw
            val mins = when (prev) { "half" -> 30; "quarter" -> 15; else -> numberEndingAt(t, i - 1)?.first }
            if (mins == null || mins !in 1..59) continue
            val h = if (w == "past") next.first else (if (next.first == 1) 12 else next.first - 1)
            val m = if (w == "past") mins else 60 - mins
            val used = hashSetOf(i - 1, i); for (x in 0 until next.second) used.add(i + 1 + x)
            numberEndingAt(t, i - 1)?.let { n -> for (x in n.second until i) used.add(x) }
            return Clock(h % 24, m, used)
        }
        // 6 baje, saade paanch baje, dedh baje, 6 bajkar 15 minute
        for (i in t.indices) {
            if (!isBaje(t[i])) continue
            val j = i - 1
            if (j < 0) continue
            val frac = Nums.FRACTION[t[j].s]
            if (frac == 1.5 || frac == 2.5) return Clock(floor(frac).toInt(), 30, hashSetOf(j, i))
            val num = numberEndingAt(t, j) ?: continue
            var h = num.first; val start = num.second; var m = 0
            if (h !in 0..24) continue
            val used = HashSet<Int>(); for (x in start..i) used.add(x)
            val off = if (start - 1 >= 0) Nums.OFFSET[t[start - 1].s] else null
            if (off != null) {
                when (off) { 0.25 -> m = 15; 0.5 -> m = 30; else -> { m = 45; h = if (h <= 1) 12 else h - 1 } }
                used.add(start - 1)
            }
            if (t[i].s in BAJKAR) {
                val mm = Nums.at(t, i + 1)
                if (mm != null && mm.first in 0..59) {
                    m = mm.first; for (x in 0 until mm.second) used.add(i + 1 + x)
                    if (i + 1 + mm.second < t.size && t[i + 1 + mm.second].s in MIN) used.add(i + 1 + mm.second)
                }
            }
            return Clock(h % 24, m, used)
        }
        // 6 pm / 7 am
        for (i in 1 until t.size) {
            if (t[i].raw != "am" && t[i].raw != "pm") continue
            val num = numberEndingAt(t, i - 1) ?: continue
            if (num.first !in 1..12) continue
            val used = HashSet<Int>(); for (x in num.second..i) used.add(x)
            return Clock(num.first % 12, 0, used)  // 12 -> 0; resolve() puts it on the right side of noon
        }
        if (!lenient) return null
        // "alarm for six thirty", "set alarm 7": a bare hour (and maybe minutes) when the sentence is clearly about an alarm
        for (i in t.indices) {
            if (t[i].raw in NOT_BARE_HOUR) continue // "alarm laga do": do / ek are words here, not clock numbers
            val n1 = Nums.at(t, i) ?: continue
            if (n1.first !in 1..24) continue
            if (i > 0 && (isUnit(t[i - 1]) || t[i - 1].raw == "percent")) continue
            val after = i + n1.second
            if (after < t.size && (isUnit(t[after]) || t[after].raw == "percent")) continue
            val used = HashSet<Int>(); for (x in 0 until n1.second) used.add(i + x)
            val n2 = Nums.at(t, after)
            if (n2 != null && n2.first in 0..59 && n2.first % 5 == 0 && !(after + n2.second < t.size && isUnit(t[after + n2.second]))) {
                for (x in 0 until n2.second) used.add(after + x)
                return Clock(n1.first % 24, n2.first, used)
            }
            return Clock(n1.first % 24, 0, used)
        }
        return null
    }

    // ---------------------------------------------------------------- day words, day parts, repeat
    private enum class Part { AM, PM, MORNING, NOON, EVENING, NIGHT }

    private fun dayPart(t: List<OText.Tok>, skip: Set<Int>): Part? {
        for ((i, x) in t.withIndex()) {
            if (i in skip) continue
            when {
                x.raw == "am" -> return Part.AM
                x.raw == "pm" -> return Part.PM
                x.s in MORNING -> return Part.MORNING
                x.s in NOON -> return Part.NOON
                x.s in EVENING -> return Part.EVENING
                x.s in NIGHT || x.s in TONIGHT -> return Part.NIGHT
            }
        }
        return null
    }

    private fun dayOffset(t: List<OText.Tok>): Int? {
        for (i in t.indices) {
            if (i + 2 < t.size && t[i].raw == "day" && t[i + 1].raw == "after" && t[i + 2].s in KAL) return 2
            if (t[i].s in PARSO) return 2
            if (t[i].s in KAL) return 1
            if (t[i].s in AAJ || t[i].s in TONIGHT) return 0
        }
        return null
    }

    private fun weekday(t: List<OText.Tok>): Int? {
        for (x in t) DOW[x.s]?.let { return it }
        return null
    }

    /** Repeat rule: bit 0 = Sunday ... bit 6 = Saturday. 0 = once. */
    fun repeatMask(t: List<OText.Tok>): Int {
        var mask = 0
        // "somvar se shukravar", "monday to friday", "mon-fri": every day in the range (wraps past Saturday)
        val joiners = setOf(OText.skel("se"), "to", "-", "till", "until", "tak", "से")
        for (i in 0 until t.size - 2) {
            val a = DOW[t[i].s] ?: continue
            if (t[i + 1].s !in joiners) continue
            val b = DOW[t[i + 2].s] ?: continue
            var d = a
            while (true) { mask = mask or (1 shl d); if (d == b) break; d = (d + 1) % 7 }
            return mask
        }
        for ((i, x) in t.withIndex()) {
            if (x.s in DAILY) return 127
            if (x.raw == "weekdays" || x.raw == "workdays") return 0b0111110
            if (x.s in HAR) {
                val n = t.getOrNull(i + 1) ?: continue
                if (n.s in DAILY || n.raw == "din" || n.raw == "day" || n.raw == "दिन" || n.raw == "roz") return 127
                DOW[n.s]?.let { mask = mask or (1 shl it) }
            }
        }
        return mask
    }

    // ---------------------------------------------------------------- put it together
    /**
     * Finds the time in a sentence. `forAlarm` = Boss means "wake me" (4..11 -> morning when only a day is given), else reminder rules
     * (1..6 -> afternoon). `lenient` also accepts a bare "alarm 6" / "six thirty" without "baje". `wake` = "5 baje utha dena": the morning.
     */
    fun parseWhen(t: List<OText.Tok>, now: ZonedDateTime, forAlarm: Boolean, lenient: Boolean, wake: Boolean = false): When? {
        val mask = repeatMask(t)
        val clock = findClock(t, false)
        val off = dayOffset(t)
        val wd = weekday(t)
        if (clock != null) return resolve(clock, t, now, off, wd, mask, forAlarm, wake)
        val dur = findDuration(t)
        if (dur != null && dur.seconds > 0) {
            val at = now.plusSeconds(dur.seconds).truncatedTo(ChronoUnit.SECONDS)
            return When(at, true, 0, at.hour, at.minute, dur.used)
        }
        val lc = if (lenient) findClock(t, true) else null
        if (lc != null) return resolve(lc, t, now, off, wd, mask, forAlarm, wake)
        return null
    }

    private fun resolve(c: Clock, t: List<OText.Tok>, now: ZonedDateTime, off: Int?, wd: Int?, mask: Int, forAlarm: Boolean, wake: Boolean): When {
        // "5 baje utha dena" without subah/shaam means the morning
        val part = dayPart(t, emptySet()) ?: if (wake && c.used.isNotEmpty() && c.hour in 3..11) Part.MORNING else null
        val h0 = c.hour
        var ambiguous = false
        var hour: Int
        if (h0 > 12) hour = h0
        else when (part) {
            Part.AM, Part.MORNING -> hour = if (h0 == 12) 0 else h0
            Part.PM, Part.EVENING -> hour = if (h0 < 12) h0 + 12 else 12
            Part.NOON -> hour = if (h0 == 0) 12 else if (h0 in 1..6) h0 + 12 else h0
            Part.NIGHT -> hour = if (h0 in 6..11) h0 + 12 else if (h0 == 12 || h0 == 0) 0 else h0
            null -> {
                hour = h0
                if (h0 != 0 && c.used.isNotEmpty()) {
                    if (off != null || wd != null || mask != 0) {
                        // a day is named but not am/pm: guess what people usually mean
                        hour = if (forAlarm) (if (h0 in 4..11) h0 else if (h0 == 12) 12 else h0 + 12) else (if (h0 in 7..11) h0 else if (h0 == 12) 12 else h0 + 12)
                        ambiguous = h0 in 1..12
                    } else ambiguous = h0 in 1..12
                }
            }
        }
        if (h0 == 0 && part == null) hour = 0
        val zone = now.zone
        var date = now.toLocalDate()
        var at: ZonedDateTime
        val mm = c.minute
        if (wd != null && off == null) {
            val cur = now.dayOfWeek.value % 7 // Sunday=0
            val delta = (wd - cur + 7) % 7
            at = now.withHour(hour % 24).withMinute(mm).withSecond(0).withNano(0).plusDays(delta.toLong())
            if (delta == 0 && !at.isAfter(now)) at = at.plusDays(7)
        } else if (off != null) {
            date = date.plusDays(off.toLong())
            at = date.atTime(hour % 24, mm).atZone(zone)
            if (off == 0 && part == null && !at.isAfter(now) && h0 in 1..12 && hour < 12) {
                val pm = at.plusHours(12)
                if (pm.isAfter(now)) at = pm
            }
        } else if (part == null && h0 in 1..12) {
            // no day, no am/pm: the next time that clock reading comes round
            val a = date.atTime(h0 % 12, mm).atZone(zone); val b = date.atTime(h0 % 12 + 12, mm).atZone(zone)
            val cands = listOf(a, b, a.plusDays(1), b.plusDays(1)).filter { it.isAfter(now) }
            at = cands.first()
        } else {
            at = date.atTime(hour % 24, mm).atZone(zone)
            if (!at.isAfter(now)) at = at.plusDays(1)
        }
        val past = !at.isAfter(now)
        return When(at, false, mask, at.hour, at.minute, c.used, past, ambiguous)
    }

    // ---------------------------------------------------------------- saying it back
    fun dayPartRoman(h: Int) = when (h) { in 4..11 -> "subah"; in 12..15 -> "dopahar"; in 16..18 -> "shaam"; else -> "raat" }
    fun dayPartHindi(h: Int) = when (h) { in 4..11 -> "सुबह"; in 12..15 -> "दोपहर"; in 16..18 -> "शाम"; else -> "रात" }

    fun clockRoman(h: Int, m: Int): String {
        val h12 = if (h % 12 == 0) 12 else h % 12
        return "${dayPartRoman(h)} $h12:${m.toString().padStart(2, '0')} baje"
    }

    fun clockHindi(h: Int, m: Int): String {
        val h12 = if (h % 12 == 0) 12 else h % 12
        val next = if (h12 == 12) 1 else h12 + 1
        val part = dayPartHindi(h)
        val body = when (m) {
            0 -> "${Nums.hindi99(h12)} बजे"
            15 -> "सवा ${Nums.hindi99(h12)} बजे"
            30 -> when (h12) { 1 -> "डेढ़ बजे"; 2 -> "ढाई बजे"; else -> "साढ़े ${Nums.hindi99(h12)} बजे" }
            45 -> "पौने ${Nums.hindi99(next)} बजे"
            else -> "${Nums.hindi99(h12)} बजकर ${Nums.hindi99(m)} मिनट"
        }
        return "$part $body"
    }

    fun dayWordRoman(at: ZonedDateTime, now: ZonedDateTime): String {
        val d = ChronoUnit.DAYS.between(now.toLocalDate(), at.toLocalDate()).toInt()
        return when (d) { 0 -> "aaj"; 1 -> "kal"; 2 -> "parso"; else -> "${at.dayOfMonth} ${MONTHS_ROMAN[at.monthValue - 1]}" }
    }
    fun dayWordHindi(at: ZonedDateTime, now: ZonedDateTime): String {
        val d = ChronoUnit.DAYS.between(now.toLocalDate(), at.toLocalDate()).toInt()
        return when (d) { 0 -> "आज"; 1 -> "कल"; 2 -> "परसों"; else -> "${at.dayOfMonth} ${MONTHS_HINDI[at.monthValue - 1]}" }
    }

    fun durRoman(sec: Long): String {
        val h = sec / 3600; val m = (sec % 3600) / 60; val s = sec % 60
        val p = ArrayList<String>()
        if (h > 0) p.add("$h ghanta")
        if (m > 0) p.add("$m minute")
        if (s > 0 || p.isEmpty()) p.add("$s second")
        return p.joinToString(" ")
    }
    fun durHindi(sec: Long): String {
        val h = sec / 3600; val m = (sec % 3600) / 60; val s = sec % 60
        val p = ArrayList<String>()
        if (h > 0) p.add(Nums.hindiWords(h) + if (h == 1L) " घंटा" else " घंटे")
        if (m > 0) p.add(Nums.hindiWords(m) + " मिनट")
        if (s > 0 || p.isEmpty()) p.add(Nums.hindiWords(s) + " सेकंड")
        return p.joinToString(" ")
    }

    val MONTHS_ROMAN = listOf("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
    val MONTHS_HINDI = listOf("जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर")
    val WEEKDAY_ROMAN = listOf("Ravivar", "Somvar", "Mangalvar", "Budhvar", "Guruvar", "Shukravar", "Shanivar")
    val WEEKDAY_HINDI = listOf("रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार")

    fun weekdayIndex(d: DayOfWeek) = d.value % 7

    fun repeatRoman(mask: Int): String = when (mask) {
        0 -> ""; 127 -> "roz"; 0b0111110 -> "Somvar se Shukravar"
        else -> (0..6).filter { mask and (1 shl it) != 0 }.joinToString(", ") { WEEKDAY_ROMAN[it] } + " ko har hafte"
    }
    fun repeatHindi(mask: Int): String = when (mask) {
        0 -> ""; 127 -> "रोज़"; 0b0111110 -> "सोमवार से शुक्रवार"
        else -> (0..6).filter { mask and (1 shl it) != 0 }.joinToString(", ") { WEEKDAY_HINDI[it] } + " को हर हफ़्ते"
    }
}
