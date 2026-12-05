package com.kira.app

import java.io.File
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * On-device wake word, no cloud, no account, no key. Pure Kotlin (no Android classes) so it can be unit-tested on a computer.
 * Boss records his own voice saying "Hey Kira", "Hello Kira", "Kira", "Suno Kira" a few times each. Every recording becomes a template of
 * MFCC features. While listening, speech segments are cut out by an energy gate and compared with every template using DTW (dynamic time warping).
 * It is speaker-dependent by design: it answers to Boss's voice and is much less likely to trigger on other people.
 */
object WakeDsp {
    const val RATE = 16000
    const val FRAME = 400      // 25 ms
    const val HOP = 160        // 10 ms
    private const val NFFT = 512
    private const val NMEL = 26
    const val NCEP = 12

    private val window = FloatArray(FRAME) { (0.54 - 0.46 * cos(2.0 * PI * it / (FRAME - 1))).toFloat() }
    private val cosT = FloatArray(NFFT / 2) { cos(2.0 * PI * it / NFFT).toFloat() }
    private val sinT = FloatArray(NFFT / 2) { -sin(2.0 * PI * it / NFFT).toFloat() }
    private val bank: Array<FloatArray> = melBank()
    private val dct: Array<FloatArray> = Array(NCEP) { k -> FloatArray(NMEL) { n -> cos(PI * (k + 1) * (n + 0.5) / NMEL).toFloat() } }

    private fun hz2mel(h: Double) = 2595.0 * log10(1.0 + h / 700.0)
    private fun mel2hz(m: Double) = 700.0 * (Math.pow(10.0, m / 2595.0) - 1.0)

    private fun melBank(): Array<FloatArray> {
        val lo = hz2mel(100.0); val hi = hz2mel(RATE / 2.0 - 200.0)
        val pts = DoubleArray(NMEL + 2) { mel2hz(lo + (hi - lo) * it / (NMEL + 1)) }
        val bins = IntArray(NMEL + 2) { ((NFFT + 1) * pts[it] / RATE).toInt().coerceIn(0, NFFT / 2) }
        return Array(NMEL) { m ->
            val f = FloatArray(NFFT / 2 + 1)
            val a = bins[m]; val b = bins[m + 1]; val c = bins[m + 2]
            for (k in a until b) if (b > a) f[k] = (k - a).toFloat() / (b - a)
            for (k in b until c) if (c > b) f[k] = (c - k).toFloat() / (c - b)
            f
        }
    }

    private fun fft(re: FloatArray, im: FloatArray) {
        val n = re.size
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while (j and bit != 0) { j = j xor bit; bit = bit shr 1 }
            j = j xor bit
            if (i < j) { val t = re[i]; re[i] = re[j]; re[j] = t; val u = im[i]; im[i] = im[j]; im[j] = u }
        }
        var len = 2
        while (len <= n) {
            val step = n / len
            var i = 0
            while (i < n) {
                for (k in 0 until len / 2) {
                    val wr = cosT[k * step]; val wi = sinT[k * step]
                    val a = i + k; val b = i + k + len / 2
                    val xr = re[b] * wr - im[b] * wi; val xi = re[b] * wi + im[b] * wr
                    re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi
                }
                i += len
            }
            len = len shl 1
        }
    }

    /** MFCC frames (NCEP numbers each), mean-normalised over the whole clip so volume and microphone colour matter less. */
    fun mfcc(x: ShortArray): Array<FloatArray> {
        if (x.size < FRAME) return emptyArray()
        val n = (x.size - FRAME) / HOP + 1
        val out = Array(n) { FloatArray(NCEP) }
        val re = FloatArray(NFFT); val im = FloatArray(NFFT); val e = FloatArray(NMEL)
        for (t in 0 until n) {
            val s = t * HOP
            java.util.Arrays.fill(re, 0f); java.util.Arrays.fill(im, 0f)
            var prev = 0f
            for (i in 0 until FRAME) {
                val v = x[s + i] / 32768f
                re[i] = (v - 0.97f * (if (i == 0) v else prev)) * window[i]
                prev = v
            }
            fft(re, im)
            for (m in 0 until NMEL) {
                var sum = 0f
                val f = bank[m]
                for (k in 0..NFFT / 2) if (f[k] != 0f) sum += f[k] * (re[k] * re[k] + im[k] * im[k])
                e[m] = ln(sum + 1e-8f)
            }
            for (k in 0 until NCEP) { var a = 0f; for (m in 0 until NMEL) a += dct[k][m] * e[m]; out[t][k] = a }
        }
        for (k in 0 until NCEP) {
            var mean = 0f; for (t in 0 until n) mean += out[t][k]; mean /= n
            for (t in 0 until n) out[t][k] -= mean
        }
        return out
    }

    /** Length-normalised DTW distance between two MFCC sequences (smaller = more alike). */
    fun dtw(a: Array<FloatArray>, b: Array<FloatArray>, cutoff: Float = Float.MAX_VALUE): Float {
        val n = a.size; val m = b.size
        if (n == 0 || m == 0) return Float.MAX_VALUE
        val band = max(abs(n - m) + 8, max(n, m) / 3)
        val inf = Float.MAX_VALUE / 4
        var prev = FloatArray(m + 1) { inf }; var cur = FloatArray(m + 1) { inf }
        prev[0] = 0f
        for (i in 1..n) {
            java.util.Arrays.fill(cur, inf)
            val centre = (i.toLong() * m / n).toInt()
            val lo = max(1, centre - band); val hi = min(m, centre + band)
            var rowMin = inf
            for (j in lo..hi) {
                var d = 0f
                val x = a[i - 1]; val y = b[j - 1]
                for (k in 0 until NCEP) { val q = x[k] - y[k]; d += q * q }
                d = sqrt(d)
                cur[j] = d + min(prev[j - 1], min(prev[j], cur[j - 1]))
                if (cur[j] < rowMin) rowMin = cur[j]
            }
            // v5.9.4: the cost only grows along a path, so when even the best cell of this row is already over the limit the end result cannot get under it: stop early (saves most of the work on non-matches)
            if (cutoff < Float.MAX_VALUE && rowMin > cutoff * (n + m)) return Float.MAX_VALUE
            val t = prev; prev = cur; cur = t
        }
        return prev[m] / (n + m)
    }

    fun dbOf(x: ShortArray, from: Int, len: Int): Double {
        var s = 0.0
        for (i in from until from + len) { val v = x[i].toDouble(); s += v * v }
        return 10.0 * log10(s / len + 1.0)
    }
}

/** Cuts speech segments (about 0.25 to 2 seconds) out of a live stream, 10 ms at a time. */
class VoiceSegmenter(private val maxFrames: Int = 220, private val onSegment: (ShortArray) -> Unit) {
    private val hop = WakeDsp.HOP
    private val pre = ArrayDeque<ShortArray>()
    private var seg = ArrayList<ShortArray>()
    private var floor = -1.0
    private var calib = 0
    private var loud = 0
    private var quiet = 0
    private var inSpeech = false
    private var tooLong = false
    private var over = 0        // frames seen after the segment became too long (they are counted, not stored: memory stays small)
    private var ema = 0.0       // smoothed loudness of the last ~0.5 s, used to re-learn the noise level after music / an alarm starts

    /** Current room-noise level in dB (about 30 to 40 is a quiet room, 55 and more is music / alarm / traffic). */
    val noiseDb: Double get() = if (floor < 0) 0.0 else floor

    fun reset() { pre.clear(); seg = ArrayList(); loud = 0; quiet = 0; inSpeech = false; tooLong = false; over = 0; carryN = 0 }

    /** Feed any number of samples. */
    private val carry = ShortArray(hop); private var carryN = 0
    fun feed(x: ShortArray, n: Int = x.size) {
        var i = 0
        while (i < n) {
            val take = min(hop - carryN, n - i)
            System.arraycopy(x, i, carry, carryN, take); carryN += take; i += take
            if (carryN == hop) { step(carry.copyOf()); carryN = 0 }
        }
    }

    private fun step(h: ShortArray) {
        val e = WakeDsp.dbOf(h, 0, h.size)
        if (floor < 0) { floor = e; calib = 1 }
        else if (calib < 30) { floor = (floor * calib + e) / (calib + 1); calib++ }
        ema = 0.9 * ema + 0.1 * e
        // v5.9.1: in a noisy place (music, alarm) the voice only needs to be 6 dB above the noise, in a quiet room still 9 dB.
        val margin = if (floor > 50.0) 6.0 else 9.0
        val speech = calib >= 30 && e > floor + margin && e > 32.0
        if (!inSpeech) {
            pre.addLast(h); if (pre.size > 20) pre.removeFirst()
            if (e < floor + 6.0) floor = 0.98 * floor + 0.02 * e // learn the room noise while it is quiet
            else if (!speech) floor += 0.004 * (e - floor)       // v5.9.1: steady loud noise (music, alarm) is slowly accepted as the new room level
            if (speech) loud++ else loud = 0
            if (loud >= 3) { inSpeech = true; quiet = 0; seg = ArrayList(pre); pre.clear(); tooLong = false; over = 0 }
        } else {
            if (!tooLong) seg.add(h) else over++
            if (speech) quiet = 0 else quiet++
            if (!tooLong && seg.size > maxFrames) tooLong = true // longer than ~2.2 s is a sentence, not a wake word (training's normal sentences pass a bigger limit)
            if (tooLong && over > 60) {
                // v5.9.1: "speech" that never stops is not speech but noise that came up suddenly (alarm, loud music). It used to keep this state for ever
                // and grow the buffer without limit. Now: give up this segment, take the current loudness as the new noise level, start fresh.
                floor = max(floor, ema)
                inSpeech = false; loud = 0; quiet = 0; seg = ArrayList(); tooLong = false; over = 0
                return
            }
            if (quiet >= 28) {
                val keep = seg.size - max(0, quiet - 10) // drop most of the trailing silence
                val total = keep * hop
                if (!tooLong && keep >= 25) {
                    val out = ShortArray(total); var p = 0
                    for (k in 0 until keep) { System.arraycopy(seg[k], 0, out, p, hop); p += hop }
                    onSegment(out)
                }
                inSpeech = false; loud = 0; quiet = 0; seg = ArrayList(); tooLong = false; over = 0
            }
        }
    }

    companion object {
        /**
         * The longest speech segment in a recorded clip, or null if nobody spoke.
         * v5.8: `quiet` = room noise recorded BEFORE the beep, fed first so the noise level is learnt from real silence (it used to be learnt from the first
         * 0.3 s after the beep, where the beep's echo made normal speech look too soft). `maxFrames` lets training accept longer normal sentences.
         */
        fun extract(clip: ShortArray, quiet: ShortArray? = null, maxFrames: Int = 220): ShortArray? {
            var best: ShortArray? = null
            val s = VoiceSegmenter(maxFrames) { if (best == null || it.size > best!!.size) best = it }
            if (quiet != null) s.feed(quiet)
            s.feed(clip)
            s.feed(ShortArray(WakeDsp.HOP * 40)) // silence so the last word is closed
            return best
        }
    }
}

/** The trained templates plus the match threshold. Saved as a small text file inside the app (never uploaded). */
class WakeModel(val templates: List<Pair<String, Array<FloatArray>>>, val threshold: Float) {
    /** Best (smallest) distance between this segment and any template. */
    fun distance(seg: ShortArray): Float {
        if (seg.size < WakeDsp.FRAME * 3) return Float.MAX_VALUE
        val f = WakeDsp.mfcc(seg)
        var best = Float.MAX_VALUE
        for ((_, t) in templates) {
            if (f.size * 10 < t.size * 5 || f.size * 5 > t.size * 10) continue // length must be within 0.5x..2x
            best = min(best, WakeDsp.dtw(f, t))
        }
        return best
    }

    /**
     * v5.9.2: stricter. The nearest template must be under the threshold AND a second, different recording must also be close (within 1.3x).
     * Boss's real "Hey Kira" is near several of his own takes; a click, a cough or a TV word is usually near only one, by luck.
     */
    fun matches(seg: ShortArray, sensitivity: Float = 1f): Boolean {
        if (seg.size < WakeDsp.FRAME * 3) return false
        val f = WakeDsp.mfcc(seg)
        val limit = threshold * sensitivity
        var best = Float.MAX_VALUE; var second = Float.MAX_VALUE
        for ((_, t) in templates) {
            if (f.size * 10 < t.size * 5 || f.size * 5 > t.size * 10) continue
            val d = WakeDsp.dtw(f, t, limit * 1.3f)
            if (d < best) { second = best; best = d } else if (d < second) second = d
        }
        return best < limit && (templates.size < 2 || second < limit * 1.3f)
    }

    fun save(f: File) {
        val sb = StringBuilder("KIRAWAKE1 ").append(threshold).append('\n')
        for ((label, t) in templates) {
            sb.append(label.replace(' ', '_')).append(' ').append(t.size).append('\n')
            for (fr in t) { sb.append(fr.joinToString(" ") { "%.4f".format(java.util.Locale.US, it) }).append('\n') }
        }
        f.writeText(sb.toString())
    }

    companion object {
        fun load(f: File): WakeModel? {
            if (!f.exists()) return null
            return try {
                val lines = f.readLines(); val head = lines[0].split(' ')
                if (head[0] != "KIRAWAKE1") return null
                val list = ArrayList<Pair<String, Array<FloatArray>>>(); var i = 1
                while (i < lines.size) {
                    val h = lines[i].split(' '); val n = h[1].toInt(); i++
                    list.add(h[0].replace('_', ' ') to Array(n) { k -> lines[i + k].split(' ').map { it.toFloat() }.toFloatArray() })
                    i += n
                }
                if (list.isEmpty()) null else WakeModel(list, head[1].toFloat())
            } catch (e: Exception) { null }
        }

        /**
         * Builds templates from Boss's recordings and sets the threshold himself:
         * "genuine" = how far each of his own recordings is from the OTHER templates, "negative" = how far ordinary speech is from all templates.
         * The threshold sits between the two when they separate, otherwise it stays strict (a missed wake is better than a false alarm every minute).
         */
        fun train(samples: Map<String, List<ShortArray>>, negatives: List<ShortArray>): WakeModel? {
            val all = ArrayList<Pair<String, Array<FloatArray>>>()
            for ((label, list) in samples) for (s in list) { val f = WakeDsp.mfcc(s); if (f.size >= 20) all.add(label to f) }
            if (all.size < 4) return null
            val genuine = all.indices.map { i -> all.indices.filter { it != i }.minOf { WakeDsp.dtw(all[i].second, all[it].second) } }
            val gMean = genuine.average().toFloat()
            val gMax = genuine.max()
            val gStd = sqrt(genuine.map { (it - gMean) * (it - gMean) }.average()).toFloat()
            val neg = negatives.mapNotNull { s -> val f = WakeDsp.mfcc(s); if (f.size < 20) null else all.minOf { WakeDsp.dtw(f, it.second) } }
            val nMin = if (neg.isEmpty()) Float.MAX_VALUE else neg.min()
            var thr = gMean + 1.5f * gStd
            thr = max(thr, gMean * 1.05f)
            if (nMin < Float.MAX_VALUE) {
                thr = if (nMin > gMax) (gMax + nMin) / 2f else min(thr, nMin * 0.92f)
            }
            return WakeModel(all, thr)
        }
    }
}
