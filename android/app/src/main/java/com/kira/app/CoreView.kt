package com.kira.app

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.view.View
import kotlin.math.*

/** Home screen ka dotted globe (amber dots + ek patli orbit ring). Sirf drawPoints, frame mein koi naya object nahi; screen par na ho to animation band. */
class CoreView(ctx: Context) : View(ctx) {
    enum class State { IDLE, LISTENING, THINKING, SPEAKING }

    var state: State = State.IDLE
        set(v) { val changed = field != v; field = v; postInvalidate(); if (changed) post { onState?.invoke(v) } }
    var onState: ((State) -> Unit)? = null
    /** Mic level, about -2..10. */
    @Volatile var level = 0f

    private val n = 1100
    private val sphere = FloatArray(n * 3).also { a ->
        val ga = (PI * (3 - sqrt(5.0))).toFloat()
        for (i in 0 until n) {
            val y = 1f - 2f * (i + 0.5f) / n; val r = sqrt(1f - y * y)
            a[i * 3] = cos(ga * i) * r; a[i * 3 + 1] = y; a[i * 3 + 2] = sin(ga * i) * r
        }
    }
    // depth buckets: peeche halke chhote, aage chamakte
    private val colors = intArrayOf(0x66A8552F, 0x99C0713A.toInt(), 0xCCD9984A.toInt(), 0xFFF2BC5C.toInt(), 0xFFFFE07A.toInt())
    private val sizes = floatArrayOf(1.3f, 1.6f, 1.9f, 2.3f, 2.8f)
    private val pts = Array(5) { FloatArray((n + 260) * 2) }
    private val count = IntArray(5)
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND }
    private val glow = Paint(Paint.ANTI_ALIAS_FLAG)
    private var spin = 0f
    private var smooth = 0f
    private var last = 0L
    private var shown = false

    override fun onVisibilityAggregated(isVisible: Boolean) {
        super.onVisibilityAggregated(isVisible); shown = isVisible; last = 0L
        if (isVisible) invalidate()
    }

    override fun onSizeChanged(w: Int, h: Int, ow: Int, oh: Int) {
        glow.shader = RadialGradient(w / 2f, h / 2f, max(1f, min(w, h) * 0.55f), 0x55752A14, 0x00752A14, Shader.TileMode.CLAMP)
    }

    private fun add(x: Float, y: Float, depth: Float) {
        val b = ((depth + 1f) * 2.5f).toInt().coerceIn(0, 4)
        val i = count[b]
        pts[b][i] = x; pts[b][i + 1] = y; count[b] = i + 2
    }

    override fun onDraw(c: Canvas) {
        val now = System.nanoTime()
        val dt = if (last == 0L) 0f else min(0.1f, (now - last) / 1e9f)
        last = now
        val speed = when (state) { State.IDLE -> 0.12f; State.LISTENING -> 0.3f; State.THINKING -> 0.9f; State.SPEAKING -> 0.45f }
        spin += dt * speed
        val target = if (state == State.LISTENING) ((level + 2f) / 12f).coerceIn(0f, 1f) else 0f
        smooth += (target - smooth) * 0.25f
        val pulse = if (state == State.SPEAKING) 0.025f * sin(now / 1.2e8).toFloat() else 0.05f * smooth
        val d = resources.displayMetrics.density
        val cx = width / 2f; val cy = height / 2f
        val half = min(width, height) / 2f
        val r = half * 0.82f * (1f + pulse)
        c.drawCircle(cx, cy, half * 1.1f, glow)
        count.fill(0)
        val cs = cos(spin); val sn = sin(spin)
        val ct = 0.93f; val st = 0.37f
        for (i in 0 until n) {
            val x = sphere[i * 3]; val y = sphere[i * 3 + 1]; val z = sphere[i * 3 + 2]
            val x1 = x * cs + z * sn; val z1 = z * cs - x * sn
            add(cx + x1 * r, cy - (y * ct - z1 * st) * r, y * st + z1 * ct)
        }
        for (i in 0 until 260) {
            val a = (i / 260.0 * 2 * PI).toFloat() + spin * 0.5f
            val ex = cos(a) * half * 0.98f; val ey = sin(a) * half * 0.66f
            add(cx + ex * 0.95f - ey * 0.31f, cy + ex * 0.31f + ey * 0.95f, -sin(a - 0.3f))
        }
        for (b in 0..4) {
            paint.color = colors[b]; paint.strokeWidth = sizes[b] * d
            c.drawPoints(pts[b], 0, count[b], paint)
        }
        if (shown && ValueAnimator.areAnimatorsEnabled()) postInvalidateDelayed(33)
    }
}
