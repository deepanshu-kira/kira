package com.kira.app

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface

/** v5.8.5: the colours of the holographic HUD look, in one place. */
object Theme {
    val bg = Color.parseColor("#0E0B0A")
    val bgEnd = Color.parseColor("#17100D")
    val card = Color.parseColor("#1A1411")
    val cardAlt = Color.parseColor("#231A15")
    val border = Color.parseColor("#3A2A20")
    val accent = Color.parseColor("#F2B35B")
    val accent2 = Color.parseColor("#D9773A")
    val accentSoft = Color.parseColor("#FFD98A")
    val text = Color.parseColor("#F4EDE4")
    val textDim = Color.parseColor("#A89788")
    val ok = Color.parseColor("#34D399")
    val warn = Color.parseColor("#FBBF24")
    val danger = Color.parseColor("#F87171")
    /** The same colour with another transparency (0..255). */
    fun fade(color: Int, alpha: Int) = (color and 0x00FFFFFF) or (alpha shl 24)
}

/** Inter for text, Poppins for titles (res/font), the phone's monospace for small HUD labels. If a font cannot load, system fonts are used. */
object Fonts {
    @Volatile private var ready = false
    var medium: Typeface = Typeface.DEFAULT; private set
    var semibold: Typeface = Typeface.DEFAULT_BOLD; private set
    var bold: Typeface = Typeface.DEFAULT_BOLD; private set
    var display: Typeface = Typeface.DEFAULT_BOLD; private set
    val mono: Typeface = Typeface.MONOSPACE
    fun init(ctx: Context) {
        if (ready) return
        try {
            val r = ctx.resources
            medium = r.getFont(R.font.inter_medium); semibold = r.getFont(R.font.inter_semibold)
            bold = r.getFont(R.font.inter_bold); display = r.getFont(R.font.poppins_bold)
            ready = true
        } catch (e: Exception) { android.util.Log.w("KIRA", "fonts not loaded", e) }
    }
}
