package com.kira.app

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.RadialGradient
import android.graphics.Shader
import android.view.View
import kotlin.math.PI
import kotlin.math.min
import kotlin.math.sin

/** The glowing core. idle = slow breathing, listening = cyan and wider, thinking = fast violet, speaking = strong pulse. */
class CoreView(ctx: Context) : View(ctx) {
    enum class State { IDLE, LISTENING, THINKING, SPEAKING }

    var state: State = State.IDLE
        set(v) { field = v; invalidate() }

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private var phase = 0f
    private var lastDraw = 0L
    private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 4f; strokeCap = Paint.Cap.ROUND }
    private val box = RectF()
    private val anim = ValueAnimator.ofFloat(0f, 1f).apply {
        duration = 2400
        repeatCount = ValueAnimator.INFINITE
        addUpdateListener { phase = it.animatedValue as Float; val now = System.currentTimeMillis(); if (now - lastDraw > 33) { lastDraw = now; invalidate() } } // ~30 fps is enough and keeps old phones fast
    }

    override fun onAttachedToWindow() { super.onAttachedToWindow(); anim.start() }
    override fun onDetachedFromWindow() { anim.cancel(); super.onDetachedFromWindow() }

    override fun onDraw(canvas: Canvas) {
        val cx = width / 2f
        val cy = height / 2f
        val base = min(width, height) * 0.26f
        val (cycles, amp, inner, outer) = when (state) {
            State.IDLE -> Look(1, 0.05f, 0xFF7B6CFF.toInt(), 0xFF38BDF8.toInt())
            State.LISTENING -> Look(2, 0.12f, 0xFF38BDF8.toInt(), 0xFF38BDF8.toInt())
            State.THINKING -> Look(4, 0.08f, 0xFFFBBF24.toInt(), 0xFF7B6CFF.toInt())
            State.SPEAKING -> Look(3, 0.16f, 0xFF7B6CFF.toInt(), 0xFFFBBF24.toInt())
        }
        val r = base * (1f + amp * sin(phase * 2f * PI.toFloat() * cycles))
        paint.shader = RadialGradient(cx, cy, r * 1.9f, intArrayOf(outer and 0x00FFFFFF or 0x66000000, Color.TRANSPARENT), floatArrayOf(0.3f, 1f), Shader.TileMode.CLAMP)
        canvas.drawCircle(cx, cy, r * 1.9f, paint)
        paint.shader = RadialGradient(cx, cy, r, intArrayOf(inner, outer, outer and 0x00FFFFFF), floatArrayOf(0f, 0.7f, 1f), Shader.TileMode.CLAMP)
        canvas.drawCircle(cx, cy, r, paint)
        val rr = r * 1.55f
        box.set(cx - rr, cy - rr, cx + rr, cy + rr)
        ring.color = (inner and 0x00FFFFFF) or 0x33000000
        canvas.drawArc(box, 0f, 360f, false, ring)
        ring.color = inner
        canvas.drawArc(box, phase * 360f * cycles, 70f, false, ring)
        // second, counter-rotating magenta ring + a faint outer one: sci-fi HUD feel
        val r2 = r * 1.95f
        box.set(cx - r2, cy - r2, cx + r2, cy + r2)
        ring.color = 0x33FF2BD6
        canvas.drawArc(box, 0f, 360f, false, ring)
        ring.color = 0xFFFBBF24.toInt()
        canvas.drawArc(box, -phase * 360f * (cycles + 1), 50f, false, ring)
    }

    private data class Look(val cycles: Int, val amp: Float, val inner: Int, val outer: Int)
}
