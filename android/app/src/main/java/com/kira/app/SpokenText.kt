package com.kira.app

/** v5.8.6: rewrites symbols and short forms into words just before the PHONE's voice speaks (the text on screen is not changed). */
object SpokenText {
    private val COMMA = Regex("(?<=\\d),(?=\\d{2,3}\\b)")
    private const val NUM = "(\\d+(?:\\.\\d+)?)"
    private val RUPEE = Regex("(?:\u20B9|\\bRs\\.?|\\bINR\\b)\\s*$NUM")
    private val PERCENT = Regex("$NUM\\s*%")
    private val CELSIUS = Regex("$NUM\\s*\u00B0\\s*C\\b")
    private val KM = Regex("$NUM\\s*km\\b")
    private val KG = Regex("$NUM\\s*kg\\b")
    private val AMP = Regex("\\s&\\s")

    fun clean(text: String, hindi: Boolean): String {
        fun word(hi: String, en: String) = if (hindi) hi else en
        var s = COMMA.replace(text, "")
        s = RUPEE.replace(s) { it.groupValues[1] + word(" \u0930\u0941\u092A\u092F\u0947", " rupees") }
        s = PERCENT.replace(s) { it.groupValues[1] + word(" \u092A\u094D\u0930\u0924\u093F\u0936\u0924", " percent") }
        s = CELSIUS.replace(s) { it.groupValues[1] + word(" \u0921\u093F\u0917\u094D\u0930\u0940", " degrees") }
        s = KM.replace(s) { it.groupValues[1] + word(" \u0915\u093F\u0932\u094B\u092E\u0940\u091F\u0930", " kilometres") }
        s = KG.replace(s) { it.groupValues[1] + word(" \u0915\u093F\u0932\u094B", " kilos") }
        return AMP.replace(s, word(" \u0914\u0930 ", " and "))
    }
}
