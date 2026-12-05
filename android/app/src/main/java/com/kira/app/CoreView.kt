package com.kira.app

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.view.View
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The KIRA core, drawn as a premium 3D holographic globe.
 *  - a lit glass sphere (key light top-left, dark night side, bright rim) with a spinning dotted "continent" shell,
 *  - latitude / longitude wire grid (near side bright, far side faint) on a tilted axis,
 *  - two tilted orbit rings with satellites that pass behind and in front of the globe,
 *  - an atmosphere halo that follows the state, and (while listening) the real microphone level.
 * idle = slow spin, listening = cyan + reacts to voice, thinking = fast spin amber/violet, speaking = strong pulse with ripples.
 * Gradients are built once; onDraw only reuses paints and one Path, so it stays smooth on old phones.
 */
class CoreView(ctx: Context) : View(ctx) {
    enum class State { IDLE, LISTENING, THINKING, SPEAKING }

    var state: State = State.IDLE
        set(v) { val changed = field != v; field = v; postInvalidate(); if (changed) post { onState?.invoke(v) } }

    /** v5.8: the home banner shows a short line for the state ("Sun rahi hoon...") next to the small orb. */
    var onState: ((State) -> Unit)? = null

    /** Microphone level (RecognitionListener.onRmsChanged, about -2..10). The globe swells a little with Boss's voice. */
    @Volatile var level: Float = 0f

    private class Look(val spin: Float, val amp: Float, val cycles: Float, val a: Int, val b: Int)
    private val looks = mapOf(
        State.IDLE to Look(0.16f, 0.018f, 1f, 0xFF22D3EE.toInt(), 0xFF3B82F6.toInt()),
        State.LISTENING to Look(0.30f, 0.030f, 2f, 0xFF5EF2FF.toInt(), 0xFF22D3EE.toInt()),
        State.THINKING to Look(0.95f, 0.025f, 4f, 0xFFFBBF24.toInt(), 0xFF22D3EE.toInt()),
        State.SPEAKING to Look(0.45f, 0.050f, 3f, 0xFF22D3EE.toInt(), 0xFF7DE8FA.toInt()),
    )

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
    private val dot = Paint(Paint.ANTI_ALIAS_FLAG)
    private val path = Path()
    private val box = RectF()
    private val TAU = 2f * PI.toFloat()

    // ---- animation clock (continuous rotation, independent of any 0..1 loop)
    private var rot = 0.6f
    private var t = 0f
    private var smooth = 0f // smoothed mic level 0..1
    private var lastTick = 0L
    private val anim = ValueAnimator.ofFloat(0f, 1f).apply {
        duration = 1000; repeatCount = ValueAnimator.INFINITE
        addUpdateListener {
            val now = System.nanoTime()
            if (now - lastTick < 30_000_000L) return@addUpdateListener // about 33 fps
            val dt = if (lastTick == 0L) 0.033f else min(0.1f, (now - lastTick) / 1e9f)
            lastTick = now
            val look = looks.getValue(state)
            rot += dt * look.spin * (TAU * 0.25f)
            t += dt
            val target = if (state == State.LISTENING) ((level + 2f) / 12f).coerceIn(0f, 1f) else 0f
            smooth += (target - smooth) * 0.25f
            invalidate()
        }
    }

    override fun onAttachedToWindow() { super.onAttachedToWindow(); lastTick = 0L; anim.start() }
    override fun onWindowVisibilityChanged(v: Int) { super.onWindowVisibilityChanged(v); if (v == VISIBLE) { if (!anim.isStarted) anim.start() } else anim.cancel() } // no drawing while the screen is off
    override fun onDetachedFromWindow() { anim.cancel(); super.onDetachedFromWindow() }

    // ---- static geometry
    private val tilt = -0.38f // axis tilt (radians): gives the globe its 3D look
    private val cosT = cos(tilt)
    private val sinT = sin(tilt)
    private val MER = 12
    private val PAR = 6
    private val SEG = 48

    /** Fibonacci sphere points kept where a cheap "land" function is high: scattered continents made of dots. */
    private val landX: FloatArray
    private val landY: FloatArray
    private val landZ: FloatArray
    init {
        val n = 1500
        val xs = ArrayList<Float>(); val ys = ArrayList<Float>(); val zs = ArrayList<Float>()
        val ga = PI.toFloat() * (3f - sqrt(5f))
        for (i in 0 until n) {
            val y = 1f - 2f * (i + 0.5f) / n
            val r = sqrt(1f - y * y)
            val th = ga * i
            val x = cos(th) * r; val z = sin(th) * r
            val lon = kotlin.math.atan2(x, z); val lat = kotlin.math.asin(y)
            val v = sin(lon * 2f + 0.7f) * cos(lat * 2.2f) + 0.55f * sin(lon * 5f - lat * 3f) + 0.35f * cos(lon * 3f + lat * 6f + 1.3f)
            if (v > 0.55f) { xs.add(x); ys.add(y); zs.add(z) }
        }
        landX = xs.toFloatArray(); landY = ys.toFloatArray(); landZ = zs.toFloatArray()
    }

    // ---- unit-size gradients (radius 1); onDraw scales the canvas instead of building new gradients per frame
    private val body = RadialGradient(-0.38f, -0.42f, 1.55f,
        intArrayOf(0xFF2E5C9E.toInt(), 0xFF14315F.toInt(), 0xFF081327.toInt(), 0xFF03060F.toInt()), floatArrayOf(0f, 0.38f, 0.74f, 1f), Shader.TileMode.CLAMP)
    private val rim = RadialGradient(0f, 0f, 1f,
        intArrayOf(Color.TRANSPARENT, Color.TRANSPARENT, 0x2238BDF8, 0x9938BDF8.toInt()), floatArrayOf(0f, 0.72f, 0.9f, 1f), Shader.TileMode.CLAMP)
    private val spec = RadialGradient(-0.42f, -0.46f, 0.36f,
        intArrayOf(0xB3FFFFFF.toInt(), 0x33FFFFFF, Color.TRANSPARENT), floatArrayOf(0f, 0.45f, 1f), Shader.TileMode.CLAMP)
    private val shade = RadialGradient(0.55f, 0.6f, 1.15f,
        intArrayOf(0x00000000, 0x00000000, 0x88000000.toInt()), floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP) // dark night side, bottom-right
    private val haloCache = HashMap<State, Pair<RadialGradient, RadialGradient>>()
    private fun halo(st: State, look: Look) = haloCache.getOrPut(st) {
        Pair(
            RadialGradient(0f, 0f, 1f, intArrayOf((look.a and 0x00FFFFFF) or 0x66000000, (look.a and 0x00FFFFFF) or 0x22000000, Color.TRANSPARENT), floatArrayOf(0.52f, 0.78f, 1f), Shader.TileMode.CLAMP),
            RadialGradient(0f, 0f, 1f, intArrayOf((look.b and 0x00FFFFFF) or 0x40000000, Color.TRANSPARENT), floatArrayOf(0.2f, 1f), Shader.TileMode.CLAMP),
        )
    }

    // ---- 3D projection: spin around the vertical axis, then tilt toward the viewer. Result in pt (x right, y down, z toward the viewer).
    private val pt = FloatArray(3)
    private fun proj(x: Float, y: Float, z: Float, spin: Float) {
        val cs = cos(spin); val sn = sin(spin)
        val x1 = x * cs + z * sn
        val z1 = -x * sn + z * cs
        val y2 = y * cosT - z1 * sinT
        val z2 = y * sinT + z1 * cosT
        pt[0] = x1; pt[1] = -y2; pt[2] = z2
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat(); val h = height.toFloat()
        if (w <= 0f || h <= 0f) return
        val cx = w / 2f; val cy = h / 2f
        val st = state
        val look = looks.getValue(st)
        val pulse = 1f + look.amp * sin(t * look.cycles * 2.2f) + 0.06f * smooth
        val R = min(w, h) * 0.27f * pulse
        val sw = max(1.5f, R / 70f)
        val (haloA, haloB) = halo(st, look)

        // 1) atmosphere halo + a coloured secondary glow
        fill.shader = haloA
        canvas.save(); canvas.translate(cx, cy); canvas.scale(R * 1.75f, R * 1.75f); canvas.drawCircle(0f, 0f, 1f, fill); canvas.restore()
        fill.shader = haloB
        canvas.save(); canvas.translate(cx + R * 0.35f, cy + R * 0.45f); canvas.scale(R * 1.9f, R * 1.9f); canvas.drawCircle(0f, 0f, 1f, fill); canvas.restore()

        drawHudRings(canvas, cx, cy, min(w, h) / 2f, look)

        // 2) far half of the two orbit rings (behind the globe)
        val s = 1f + look.spin
        drawRing(canvas, cx, cy, R, 1.42f, 1f, 0.5f, look.b, sw, t * 0.8f * s, false)
        drawRing(canvas, cx, cy, R, 1.62f, 0.6f, -0.9f, 0xFFFBBF24.toInt(), sw, -t * 0.55f * s, false)

        // 3) the globe: lit glass body
        fill.shader = body
        canvas.save(); canvas.translate(cx, cy); canvas.scale(R, R); canvas.drawCircle(0f, 0f, 1f, fill); canvas.restore()

        // 4) far-side wires (seen through the glass), dotted land, near-side wires
        drawGrid(canvas, cx, cy, R, look, sw, back = true)
        drawLand(canvas, cx, cy, R, look)
        drawGrid(canvas, cx, cy, R, look, sw, back = false)

        // 5) night side, rim light, specular highlight, thin edge line
        fill.shader = shade
        canvas.save(); canvas.translate(cx, cy); canvas.scale(R, R); canvas.drawCircle(0f, 0f, 1f, fill); canvas.restore()
        fill.shader = rim
        canvas.save(); canvas.translate(cx, cy); canvas.scale(R, R); canvas.drawCircle(0f, 0f, 1f, fill); canvas.restore()
        fill.shader = spec
        canvas.save(); canvas.translate(cx, cy); canvas.scale(R, R); canvas.drawCircle(0f, 0f, 1f, fill); canvas.restore()
        line.color = (look.a and 0x00FFFFFF) or 0x55000000; line.strokeWidth = sw
        box.set(cx - R, cy - R, cx + R, cy + R); canvas.drawOval(box, line)

        // 6) near half of the orbit rings + satellites (in front of the globe)
        drawRing(canvas, cx, cy, R, 1.42f, 1f, 0.5f, look.b, sw, t * 0.8f * s, true)
        drawRing(canvas, cx, cy, R, 1.62f, 0.6f, -0.9f, 0xFFFBBF24.toInt(), sw, -t * 0.55f * s, true)

        // 7) speaking / loud voice: soft ripples travelling outwards
        if (st == State.SPEAKING || (st == State.LISTENING && smooth > 0.15f)) {
            for (i in 0 until 3) {
                val k = (t * 0.7f + i / 3f) % 1f
                val rr = R * (1.05f + k * 0.75f)
                line.color = (look.a and 0x00FFFFFF) or (((1f - k) * 0.35f * 255f).toInt() shl 24)
                line.strokeWidth = sw
                box.set(cx - rr, cy - rr, cx + rr, cy + rr); canvas.drawOval(box, line)
            }
        }
    }

    /** v5.8.5: flat instrument rings around the globe: a tick scale and two sets of arcs turning against each other. [half] = half the view size. */
    private fun drawHudRings(c: Canvas, cx: Float, cy: Float, half: Float, look: Look) {
        val u = half / 100f
        val turn = (t * (12f + look.spin * 60f)) % 360f
        line.color = Theme.fade(look.a, 0x66); line.strokeWidth = u * 0.9f
        for (i in 0 until 72) {
            val ang = (i / 72f) * TAU
            val inner = half - u * (if (i % 6 == 0) 9f else 5f)
            c.drawLine(cx + cos(ang) * inner, cy + sin(ang) * inner, cx + cos(ang) * (half - u * 2f), cy + sin(ang) * (half - u * 2f), line)
        }
        val r1 = half - u * 13f
        box.set(cx - r1, cy - r1, cx + r1, cy + r1)
        line.color = Theme.fade(look.a, 0xCC); line.strokeWidth = u * 2.2f
        for (i in 0 until 3) c.drawArc(box, turn + i * 120f, 58f, false, line)
        val r2 = half - u * 19f
        box.set(cx - r2, cy - r2, cx + r2, cy + r2)
        line.color = Theme.fade(look.b, 0x88); line.strokeWidth = u
        for (i in 0 until 6) c.drawArc(box, -turn * 1.6f + i * 60f, 34f, false, line)
    }

    /** One tilted orbit ring (an ellipse rolled by [roll]). Draws only its far half or only its near half, plus the satellite when it is on that half. */
    private fun drawRing(c: Canvas, cx: Float, cy: Float, R: Float, rx: Float, flat: Float, roll: Float, color: Int, sw: Float, satAngle: Float, front: Boolean) {
        val a = R * rx
        val b = a * (0.12f + 0.28f * flat)
        val cr = cos(roll); val sr = sin(roll)
        val steps = 72
        path.reset(); var pen = false
        for (i in 0..steps) {
            val ang = (i.toFloat() / steps) * TAU
            if ((sin(ang) > 0f) != front) { pen = false; continue } // lower half of the ellipse is nearer to the viewer
            val ex = cos(ang) * a; val ey = sin(ang) * b
            val x = cx + ex * cr - ey * sr; val y = cy + ex * sr + ey * cr
            if (!pen) { path.moveTo(x, y); pen = true } else path.lineTo(x, y)
        }
        line.color = (color and 0x00FFFFFF) or (if (front) 0x99000000.toInt() else 0x33000000)
        line.strokeWidth = if (front) sw * 1.2f else sw * 0.9f
        c.drawPath(path, line)
        val sa = ((satAngle % TAU) + TAU) % TAU
        if ((sin(sa) > 0f) == front) {
            val ex = cos(sa) * a; val ey = sin(sa) * b
            val x = cx + ex * cr - ey * sr; val y = cy + ex * sr + ey * cr
            dot.color = (color and 0x00FFFFFF) or 0x33000000; c.drawCircle(x, y, R * 0.085f, dot)
            dot.color = color; c.drawCircle(x, y, R * 0.034f, dot)
            dot.color = Color.WHITE; c.drawCircle(x, y, R * 0.014f, dot)
        }
    }

    /** Latitude / longitude wire grid. back = far side (very faint), else the near side (brighter). */
    private fun drawGrid(c: Canvas, cx: Float, cy: Float, R: Float, look: Look, sw: Float, back: Boolean) {
        line.color = (look.a and 0x00FFFFFF) or ((if (back) 0x1A else 0x5A) shl 24)
        line.strokeWidth = sw * 0.8f
        for (m in 0 until MER) {
            val lon = m * (TAU / MER)
            path.reset(); var pen = false
            for (i in 0..SEG) {
                val lat = -PI.toFloat() / 2f + i * (PI.toFloat() / SEG)
                proj(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon), rot)
                if ((pt[2] >= 0f) == back) { pen = false; continue }
                val px = cx + pt[0] * R; val py = cy + pt[1] * R
                if (!pen) { path.moveTo(px, py); pen = true } else path.lineTo(px, py)
            }
            c.drawPath(path, line)
        }
        for (p in 1..PAR) {
            val lat = -PI.toFloat() / 2f + p * (PI.toFloat() / (PAR + 1))
            path.reset(); var pen = false
            for (i in 0..SEG) {
                val lon = i * (TAU / SEG)
                proj(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon), rot)
                if ((pt[2] >= 0f) == back) { pen = false; continue }
                val px = cx + pt[0] * R; val py = cy + pt[1] * R
                if (!pen) { path.moveTo(px, py); pen = true } else path.lineTo(px, py)
            }
            c.drawPath(path, line)
        }
    }

    /** The dotted continents: near-side dots only; bigger and brighter at the centre, tiny and dim at the edge (depth cue), brighter toward the light. */
    private fun drawLand(c: Canvas, cx: Float, cy: Float, R: Float, look: Look) {
        val base = look.b and 0x00FFFFFF
        val r0 = max(1.1f, R / 95f)
        for (i in landX.indices) {
            proj(landX[i], landY[i], landZ[i], rot)
            val z = pt[2]
            if (z <= 0.02f) continue
            val lit = (0.55f + 0.45f * ((-pt[0] * 0.6f) + (-pt[1] * 0.7f) + 0.5f)).coerceIn(0.25f, 1f)
            val a = (z * lit * 255f * 0.95f).toInt().coerceIn(0, 255)
            dot.color = base or (a shl 24)
            c.drawCircle(cx + pt[0] * R, cy + pt[1] * R, r0 * (0.55f + 0.6f * z), dot)
        }
    }
}
