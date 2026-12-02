package com.kira.app

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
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
    private val anim = ValueAnimator.ofFloat(0f, 1f).apply {
        duration = 2400
        repeatCount = ValueAnimator.INFINITE
        addUpdateListener { phase = it.animatedValue as Float; invalidate() }
    }

    override fun onAttachedToWindow() { super.onAttachedToWindow(); anim.start() }
    override fun onDetachedFromWindow() { anim.cancel(); super.onDetachedFromWindow() }

    override fun onDraw(canvas: Canvas) {
        val cx = width / 2f
        val cy = height / 2f
        val base = min(width, height) * 0.26f
        val (cycles, amp, inner, outer) = when (state) {
            State.IDLE -> Look(1, 0.05f, 0xFF22D3EE.toInt(), 0xFF7C3AED.toInt())
            State.LISTENING -> Look(2, 0.12f, 0xFF67E8F9.toInt(), 0xFF22D3EE.toInt())
            State.THINKING -> Look(4, 0.08f, 0xFFA78BFA.toInt(), 0xFF7C3AED.toInt())
            State.SPEAKING -> Look(3, 0.16f, 0xFF22D3EE.toInt(), 0xFFA855F7.toInt())
        }
        val r = base * (1f + amp * sin(phase * 2f * PI.toFloat() * cycles))
        paint.shader = RadialGradient(cx, cy, r * 1.9f, intArrayOf(outer and 0x00FFFFFF or 0x66000000, Color.TRANSPARENT), floatArrayOf(0.3f, 1f), Shader.TileMode.CLAMP)
        canvas.drawCircle(cx, cy, r * 1.9f, paint)
        paint.shader = RadialGradient(cx, cy, r, intArrayOf(inner, outer, outer and 0x00FFFFFF), floatArrayOf(0f, 0.7f, 1f), Shader.TileMode.CLAMP)
        canvas.drawCircle(cx, cy, r, paint)
    }

    private data class Look(val cycles: Int, val amp: Float, val inner: Int, val outer: Int)
}
