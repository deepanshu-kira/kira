package com.kira.app

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.Shader
import android.graphics.drawable.Drawable

/**
 * v5.8.5: the HUD panel shape: two cut corners (top-left, bottom-right), a thin glowing edge and, if [brackets] is on,
 * bright corner marks. [d] = screen density.
 */
class HudPanel(
    private val d: Float,
    private val fill: Int,
    private val edge: Int = Theme.border,
    private val cut: Float = 14f,
    private val brackets: Boolean = false,
    private val fillEnd: Int = fill,
) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val path = Path()

    override fun onBoundsChange(b: Rect) {
        val i = d
        val l = b.left + i; val t = b.top + i; val r = b.right - i; val bt = b.bottom - i
        path.reset()
        path.addRoundRect(l, t, r, bt, 16f * d, 16f * d, Path.Direction.CW)
        paint.shader = if (fillEnd != fill) LinearGradient(l, t, r, bt, fill, fillEnd, Shader.TileMode.CLAMP) else null
    }

    override fun draw(canvas: Canvas) {
        paint.color = fill
        canvas.drawPath(path, paint)
        line.color = edge; line.strokeWidth = d
        canvas.drawPath(path, line)
    }

    override fun setAlpha(alpha: Int) {}
    override fun setColorFilter(colorFilter: ColorFilter?) {}
    @Deprecated("required by Drawable")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}

/** The screen background: deep navy, a faint tech grid and a soft cyan light behind the core. */
class HudBackdrop(private val d: Float) : Drawable() {
    private val base = Paint()
    private val grid = Paint().apply { color = Theme.fade(Theme.accent, 0x12); strokeWidth = 1f }
    private val glow = Paint()

    override fun onBoundsChange(b: Rect) {
        base.shader = LinearGradient(0f, b.top.toFloat(), 0f, b.bottom.toFloat(), Theme.bg, Theme.bgEnd, Shader.TileMode.CLAMP)
        glow.shader = RadialGradient(b.exactCenterX(), b.height() * 0.24f, maxOf(1f, b.width() * 0.75f),
            Theme.fade(Theme.accent, 0x2A), Theme.fade(Theme.accent, 0), Shader.TileMode.CLAMP)
    }

    override fun draw(canvas: Canvas) {
        val b = bounds
        canvas.drawRect(b, base)
        canvas.drawRect(b, glow)
    }

    override fun setAlpha(alpha: Int) {}
    override fun setColorFilter(colorFilter: ColorFilter?) {}
    @Deprecated("required by Drawable")
    override fun getOpacity() = PixelFormat.OPAQUE
}
