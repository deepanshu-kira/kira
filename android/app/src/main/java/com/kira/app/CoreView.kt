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
        addUpdateListener { phase = it.animatedValue as Float; val now = System.currentTimeMillis(); if (now - lastDraw > (if (state == State.IDLE) 50 else 33)) { lastDraw = now; invalidate() } } // 20 fps while idle, 30 while she works: enough, and it keeps old phones fast
    }

    override fun onAttachedToWindow() { super.onAttachedToWindow(); anim.start() }
    override fun onWindowVisibilityChanged(v: Int) { super.onWindowVisibilityChanged(v); if (v == VISIBLE) { if (!anim.isStarted) anim.start() } else anim.cancel() } // no drawing while the screen is off
    override fun onDetachedFromWindow() { anim.cancel(); super.onDetachedFromWindow() }

    // Gradients and looks are built once per state. onDraw used to create two RadialGradients and a Look object on every frame (30 times a second, for ever),
    // which kept the garbage collector busy and made the whole screen stutter on older phones.
    private class Shaders(val glow: RadialGradient, val core: RadialGradient)
    private val looks = mapOf(
        State.IDLE to Look(1, 0.05f, 0xFF7B6CFF.toInt(), 0xFF38BDF8.toInt()),
        State.LISTENING to Look(2, 0.12f, 0xFF38BDF8.toInt(), 0xFF38BDF8.toInt()),
        State.THINKING to Look(4, 0.08f, 0xFFFBBF24.toInt(), 0xFF7B6CFF.toInt()),
        State.SPEAKING to Look(3, 0.16f, 0xFF7B6CFF.toInt(), 0xFFFBBF24.toInt()),
    )
    private val shaders = HashMap<State, Shaders>()
    /** Unit-size gradients (radius 1): onDraw scales the canvas instead of building a new gradient for each radius. */
    private fun shadersFor(st: State, look: Look): Shaders = shaders.getOrPut(st) {
        Shaders(
            RadialGradient(0f, 0f, 1f, intArrayOf(look.outer and 0x00FFFFFF or 0x66000000, Color.TRANSPARENT), floatArrayOf(0.3f, 1f), Shader.TileMode.CLAMP),
            RadialGradient(0f, 0f, 1f, intArrayOf(look.inner, look.outer, look.outer and 0x00FFFFFF), floatArrayOf(0f, 0.7f, 1f), Shader.TileMode.CLAMP),
        )
    }

    override fun onDraw(canvas: Canvas) {
        val cx = width / 2f
        val cy = height / 2f
        val base = min(width, height) * 0.26f
        val st = state
        val look = looks.getValue(st)
        val cycles = look.cycles
        val inner = look.inner
        val r = base * (1f + look.amp * sin(phase * 2f * PI.toFloat() * cycles))
        val sh = shadersFor(st, look)
        canvas.save()
        canvas.translate(cx, cy)
        paint.shader = sh.glow
        canvas.save(); canvas.scale(r * 1.9f, r * 1.9f); canvas.drawCircle(0f, 0f, 1f, paint); canvas.restore()
        paint.shader = sh.core
        canvas.save(); canvas.scale(r, r); canvas.drawCircle(0f, 0f, 1f, paint); canvas.restore()
        canvas.restore()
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
