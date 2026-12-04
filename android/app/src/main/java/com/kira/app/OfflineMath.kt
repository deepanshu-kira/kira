package com.kira.app

import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.pow
import kotlin.math.roundToLong

/** Plain-code maths for the offline brain. Ports of src/skills/{calculator,unit_convert,finance,everyday}.ts. No Android classes. */
object OMath {
    class Bad(msg: String) : Exception(msg)

    fun trim(n: Double, d: Int = 6): String {
        if (n.isNaN() || n.isInfinite()) return n.toString()
        val s = java.math.BigDecimal(n).setScale(d, java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()
        return if (s == "-0") "0" else s
    }

    /** 1234567.5 -> "12,34,567.5" (Indian digit grouping). */
    fun indian(n: Double, maxDecimals: Int = 2): String {
        if (n.isNaN() || n.isInfinite()) return n.toString()
        val fixed = java.math.BigDecimal(abs(n)).setScale(maxDecimals, java.math.RoundingMode.HALF_UP).toPlainString()
        val parts = fixed.split('.')
        val intPart = parts[0]
        val frac = (parts.getOrNull(1) ?: "").trimEnd('0')
        val last3 = intPart.takeLast(3)
        val rest = intPart.dropLast(3)
        val grouped = if (rest.isNotEmpty()) rest.reversed().chunked(2).joinToString(",").reversed() + "," + last3 else last3
        val zero = intPart.trimStart('0').isEmpty() && frac.isEmpty()
        return (if (n < 0 && !zero) "-" else "") + grouped + (if (frac.isNotEmpty()) ".$frac" else "")
    }

    fun rs(n: Double) = "Rs " + indian(n, 2)

    /** Safe maths: our own tokenizer + recursive-descent parser. No eval. Same grammar as the Worker's calculator skill. */
    fun eval(src: String): Double {
        val s = src.lowercase().replace(",", "").replace("×", "*").replace("÷", "/")
            .replace(Regex("(?<=[\\d)])\\s*x\\s*(?=[\\d(.])"), "*").replace(Regex("\\bpi\\b"), Math.PI.toString())
        var i = 0
        fun ws() { while (i < s.length && s[i] == ' ') i++ }
        fun fn(name: String, x: Double): Double = when (name) {
            "sqrt" -> Math.sqrt(x); "abs" -> abs(x); "ln" -> Math.log(x); "log" -> Math.log10(x)
            "sin" -> Math.sin(Math.toRadians(x)); "cos" -> Math.cos(Math.toRadians(x)); "tan" -> Math.tan(Math.toRadians(x))
            "round" -> Math.round(x).toDouble(); "floor" -> floor(x); "ceil" -> Math.ceil(x)
            else -> throw Bad("'$name' samajh nahi aaya")
        }
        lateinit var add: () -> Double
        lateinit var pow: () -> Double
        fun num(): Double {
            ws()
            if (i >= s.length) throw Bad("expression adhoora hai")
            if (s[i] == '(') { i++; val v = add(); ws(); if (i >= s.length || s[i] != ')') throw Bad("bracket band nahi"); i++; return v }
            if (s[i] == '-') { i++; return -pow() }
            if (s[i] == '+') { i++; return pow() }
            val name = Regex("^[a-z]+").find(s.substring(i))
            if (name != null) {
                i += name.value.length; ws()
                if (i >= s.length || s[i] != '(') throw Bad("bracket chahiye")
                i++; val v = add(); ws(); if (i >= s.length || s[i] != ')') throw Bad("bracket band nahi"); i++
                return fn(name.value, v)
            }
            val m = Regex("^(\\d+\\.?\\d*|\\.\\d+)(e[+-]?\\d+)?").find(s.substring(i)) ?: throw Bad("expression samajh nahi aaya")
            i += m.value.length
            return m.value.toDouble()
        }
        fun pct(): Double { var v = num(); ws(); while (i < s.length && s[i] == '%') { i++; v /= 100; ws() }; return v }
        pow = {
            val b = pct(); ws()
            if (i < s.length && (s[i] == '^' || (s[i] == '*' && i + 1 < s.length && s[i + 1] == '*'))) { i += if (s[i] == '^') 1 else 2; b.pow(pow()) } else b
        }
        fun mul(): Double {
            var v = pow()
            while (true) {
                ws()
                if (i >= s.length) return v
                val c = s[i]
                if (c == '*' && !(i + 1 < s.length && s[i + 1] == '*')) { i++; v *= pow() }
                else if (c == '/') { i++; val d = pow(); if (d == 0.0) throw Bad("zero se bhaag nahi hota"); v /= d }
                else if (c == 'm' && s.startsWith("mod", i)) { i += 3; v %= pow() }
                else return v
            }
        }
        add = {
            var v = mul()
            while (true) {
                ws()
                if (i >= s.length) break
                val c = s[i]
                if (c == '+') { i++; v += mul() } else if (c == '-') { i++; v -= mul() } else break
            }
            v
        }
        val out = add(); ws()
        if (i < s.length) throw Bad("expression adhoora ya galat hai")
        if (out.isNaN() || out.isInfinite()) throw Bad("jawab bahut bada hai")
        return out
    }

    // ---- finance (same formulas as src/skills/finance.ts)
    fun emi(p: Double, annualPct: Double, months: Int): String {
        val r = annualPct / 1200
        if (p <= 0 || months <= 0 || r < 0 || months > 600) throw Bad("Principal, rate aur samay sahi bolo (max 50 saal).")
        val e = if (r == 0.0) p / months else p * r * (1 + r).pow(months) / ((1 + r).pow(months) - 1)
        return "EMI ${rs(e)} / mahina, $months mahine. Kul bhugtan ${rs(e * months)}, byaaj ${rs(e * months - p)}."
    }

    fun sip(monthly: Double, annualPct: Double, years: Double): String {
        val r = annualPct / 1200; val n = (years * 12).roundToLong().toInt()
        if (monthly <= 0 || n <= 0 || n > 600 || r < 0) throw Bad("Amount, rate aur saal sahi bolo.")
        val fv = if (r == 0.0) monthly * n else monthly * (((1 + r).pow(n) - 1) / r) * (1 + r)
        return "${rs(monthly)}/mahina ${trim(years, 2)} saal, ${trim(annualPct, 2)}% par: lagbhag ${rs(fv)}. Jama ${rs(monthly * n)}, kamai ${rs(fv - monthly * n)}. (Sirf andaaza, guarantee nahi.)"
    }

    fun gst(amount: Double, rate: Double, remove: Boolean): String {
        if (amount < 0 || rate < 0 || rate > 100) throw Bad("Amount ya rate sahi nahi hai.")
        if (remove) { val base = amount * 100 / (100 + rate); return "Total ${rs(amount)} mein GST ${trim(rate, 2)}%: base ${rs(base)}, GST ${rs(amount - base)}." }
        val g = amount * rate / 100
        return "${rs(amount)} + GST ${trim(rate, 2)}% = ${rs(amount + g)} (GST ${rs(g)})."
    }

    fun bmi(kg: Double, cm: Double): String {
        val h = cm / 100
        if (kg < 10 || kg > 400 || h < 0.5 || h > 2.6) throw Bad("Weight (kg) aur height (cm) sahi bolo.")
        val b = kg / (h * h)
        val cat = if (b < 18.5) "kam vazan" else if (b < 25) "normal" else if (b < 30) "zyada vazan" else "motapa"
        return "BMI ${trim(b, 1)} ($cat). Is height par healthy range ${trim(18.5 * h * h, 1)}-${trim(24.9 * h * h, 1)} kg. (Sirf jaankari, doctor ki salah nahi.)"
    }
}

/** Unit conversion (port of unit_convert.ts) with Hindi names added. Keys are skeletons so spelling differences still match. */
object OUnits {
    private val GROUPS: Map<String, Map<String, Double>> = mapOf(
        "length" to mapOf("mm" to 0.001, "cm" to 0.01, "m" to 1.0, "km" to 1000.0, "inch" to 0.0254, "ft" to 0.3048, "yard" to 0.9144, "mile" to 1609.344),
        "mass" to mapOf("mg" to 1e-6, "g" to 0.001, "kg" to 1.0, "quintal" to 100.0, "tonne" to 1000.0, "lb" to 0.45359237, "oz" to 0.028349523125, "tola" to 0.01166),
        "volume" to mapOf("ml" to 0.001, "l" to 1.0, "gallon" to 3.785411784, "cup" to 0.2365882365, "tbsp" to 0.01478676, "tsp" to 0.00492892),
        "speed" to mapOf("m/s" to 1.0, "km/h" to 1 / 3.6, "mph" to 0.44704, "knot" to 0.514444),
        "area" to mapOf("sqm" to 1.0, "sqft" to 0.09290304, "sqyd" to 0.83612736, "acre" to 4046.8564224, "hectare" to 10000.0, "sqkm" to 1e6, "bigha" to 2529.29),
        "data" to mapOf("byte" to 1.0, "kb" to 1024.0, "mb" to 1024.0.pow(2), "gb" to 1024.0.pow(3), "tb" to 1024.0.pow(4)),
        "time" to mapOf("sec" to 1.0 / 60, "min" to 1.0, "hour" to 60.0, "day" to 1440.0, "week" to 10080.0),
    )
    private val ALIAS: Map<String, List<String>> = mapOf(
        "mm" to listOf("millimeter", "millimetre", "मिलीमीटर"), "cm" to listOf("centimeter", "centimetre", "सेंटीमीटर", "सेमी"), "m" to listOf("meter", "metre", "meters", "मीटर"),
        "km" to listOf("kilometer", "kilometre", "kms", "kilometers", "किलोमीटर", "किमी"), "inch" to listOf("inches", "in", "इंच"), "ft" to listOf("feet", "foot", "fut", "फुट", "फीट"),
        "yard" to listOf("yards", "yd", "गज"), "mile" to listOf("miles", "mi", "मील"),
        "g" to listOf("gram", "grams", "gm", "ग्राम"), "mg" to listOf("milligram"), "kg" to listOf("kilogram", "kilo", "kgs", "kilos", "किलो", "किलोग्राम", "केजी"),
        "quintal" to listOf("quintals", "क्विंटल"), "tonne" to listOf("ton", "tons", "tonnes", "टन"), "lb" to listOf("pound", "pounds", "lbs", "पाउंड"), "oz" to listOf("ounce", "ounces", "आउंस"), "tola" to listOf("तोला"),
        "l" to listOf("litre", "liter", "litres", "liters", "ltr", "लीटर"), "ml" to listOf("millilitre", "milliliter", "मिलीलीटर"), "gallon" to listOf("gallons", "gal", "गैलन"), "cup" to listOf("cups", "कप"),
        "km/h" to listOf("kmh", "kph", "kmph"), "m/s" to listOf("mps"), "knot" to listOf("knots"), "sqm" to listOf("sqmeter", "sq.m"), "sqft" to listOf("sqfeet", "sq.ft"), "sqyd" to listOf("gaj"),
        "acre" to listOf("acres", "एकड़"), "hectare" to listOf("hectares", "ha", "हेक्टेयर"), "bigha" to listOf("bighas", "बीघा"),
        "byte" to listOf("bytes", "b"), "kb" to listOf("kilobyte", "kilobytes"), "mb" to listOf("megabyte", "megabytes"), "gb" to listOf("gigabyte", "gigabytes"), "tb" to listOf("terabyte"),
        "sec" to listOf("seconds", "second", "सेकंड", "सेकेंड"), "min" to listOf("minute", "minutes", "mins", "मिनट"), "hour" to listOf("hours", "hr", "hrs", "घंटा", "घंटे", "ghanta", "ghante"),
        "day" to listOf("days", "din", "दिन"), "week" to listOf("weeks", "hafta", "hafte", "हफ्ता", "हफ्ते"),
    )
    private val TEMP_ALIAS: Map<String, List<String>> = mapOf(
        "c" to listOf("c", "celsius", "centigrade", "सेल्सियस", "डिग्री सेल्सियस", "सेल्सिअस"), "f" to listOf("f", "fahrenheit", "farenheit", "फारेनहाइट", "फैरेनहाइट"), "k" to listOf("kelvin", "केल्विन"),
    )

    private val unitBySkel: Map<String, String> = buildMap {
        for (g in GROUPS.values) for (u in g.keys) put(OText.skel(u), u)
        for ((u, l) in ALIAS) for (a in l) putIfAbsent(OText.skel(a), u)
    }
    private val tempBySkel: Map<String, String> = buildMap { for ((u, l) in TEMP_ALIAS) for (a in l) put(OText.skel(a), u) }

    /** Ambiguous one-letter things ("c", "f", "b", "g", "m") only count when the sentence is clearly about converting. */
    fun unit(skelToken: String): String? = unitBySkel[skelToken] ?: tempBySkel[skelToken]?.let { "temp:$it" }

    fun convert(v: Double, from: String, to: String): String? {
        if (from.startsWith("temp:") && to.startsWith("temp:")) {
            val ff = from.removePrefix("temp:"); val tt = to.removePrefix("temp:")
            val c = when (ff) { "c" -> v; "f" -> (v - 32) * 5 / 9; else -> v - 273.15 }
            val out = when (tt) { "c" -> c; "f" -> c * 9 / 5 + 32; else -> c + 273.15 }
            return "${OMath.trim(v)} degree ${ff.uppercase()} = ${OMath.trim(out, 2)} degree ${tt.uppercase()}"
        }
        for (g in GROUPS.values) {
            val a = g[from]; val b = g[to]
            if (a != null && b != null) return "${OMath.trim(v)} $from = ${OMath.trim(v * a / b, 6)} $to"
        }
        return null
    }
}
