package com.kira.app

import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * One consistent dark KIRA popup used everywhere (replaces the plain system AlertDialog).
 * - only ONE popup is on screen at a time (a new one replaces the old one, so they never pile up)
 * - never shown on a finished/destroyed screen (that used to crash with "BadTokenException")
 * - long text scrolls inside the popup and the buttons always stay visible
 * - buttons never get cut off: many or long labels switch to a full-width column
 */
class Hud(private val act: Activity) {
    private class MaxScroll(ctx: Context, private val maxPx: Int) : ScrollView(ctx) {
        override fun onMeasure(w: Int, h: Int) { super.onMeasure(w, View.MeasureSpec.makeMeasureSpec(maxPx, View.MeasureSpec.AT_MOST)) }
    }
    private class Btn(val label: String, val kind: Int, val cb: (() -> Unit)?)

    companion object {
        private var current: Dialog? = null
        /** v5.8: a "sticky" popup (wake word training) is open: other popups wait instead of replacing it (that used to make the training vanish). */
        private var sticky: Dialog? = null
        fun dismissCurrent() { try { current?.dismiss() } catch (_: Exception) { }; current = null; sticky = null }

        /** A styled text box for use inside a popup. */
        fun input(act: Activity, hintText: String, multiline: Boolean = false, initial: String = ""): EditText = EditText(act).apply {
            setHint(hintText); setText(initial); setHintTextColor(Theme.textDim); setTextColor(Color.WHITE); textSize = 15f
            inputType = if (multiline) InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                        else InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            if (multiline) { minLines = 3; maxLines = 6; gravity = Gravity.TOP or Gravity.START }
            val d = act.resources.displayMetrics.density
            background = HudPanel(d, Theme.bg, Theme.border, 10f)
            setPadding((12 * d).toInt(), (10 * d).toInt(), (12 * d).toInt(), (10 * d).toInt())
        }
    }

    private var titleText = ""
    private var msg: String? = null
    private var body: View? = null
    private var labels: List<String>? = null
    private var onItem: ((Int) -> Unit)? = null
    private var onCancelCb: (() -> Unit)? = null
    private val buttons = ArrayList<Btn>()

    fun title(t: String) = apply { titleText = t }
    fun message(m: String) = apply { msg = m }
    fun view(v: View) = apply { body = v }
    fun items(list: List<String>, pick: (Int) -> Unit) = apply { labels = list; onItem = pick }
    fun positive(label: String, cb: (() -> Unit)? = null) = apply { buttons.add(Btn(label, 0, cb)) }
    fun negative(label: String, cb: (() -> Unit)? = null) = apply { buttons.add(0, Btn(label, 2, cb)) }
    fun danger(label: String, cb: (() -> Unit)? = null) = apply { buttons.add(Btn(label, 1, cb)) }
    fun neutral(label: String, cb: (() -> Unit)? = null) = apply {
        val at = buttons.indexOfFirst { it.kind == 0 }
        buttons.add(if (at < 0) buttons.size else at, Btn(label, 2, cb))
    }
    fun onCancel(cb: () -> Unit) = apply { onCancelCb = cb }
    private var stickyMode = false
    /** v5.8: cannot be closed by Back or by tapping outside, and other popups do not replace it. Close it with its own button or dismissCurrent(). */
    fun sticky() = apply { stickyMode = true }

    private fun dp(v: Int) = (v * act.resources.displayMetrics.density).toInt()
    private fun bg(fill: Int, cut: Int, edge: Int = Theme.border, brackets: Boolean = false) =
        HudPanel(act.resources.displayMetrics.density, fill, edge, cut.toFloat(), brackets)

    private var header: View? = null
    private var tallMode = false
    /** v5.8.5: a part that stays fixed above the scrolling area (Settings status card and tabs). */
    fun header(v: View) = apply { header = v }
    /** v5.8.5: a taller popup for long screens (Settings). */
    fun tall() = apply { tallMode = true }

    fun show(): Dialog? {
        if (act.isFinishing || act.isDestroyed) return null
        if (!stickyMode && sticky?.isShowing == true) return null // the sticky popup stays; this one is skipped
        dismissCurrent()
        Fonts.init(act)
        val d = Dialog(act)
        d.requestWindowFeature(Window.FEATURE_NO_TITLE)
        val screen = act.resources.displayMetrics
        val panel = LinearLayout(act).apply {
            orientation = LinearLayout.VERTICAL
            background = bg(Theme.card, 22, Theme.border, true)
            setPadding(dp(20), dp(18), dp(20), dp(14))
        }
        if (titleText.isNotEmpty()) panel.addView(TextView(act).apply {
            text = titleText.uppercase(); textSize = 15f; setTextColor(Theme.accentSoft); typeface = Fonts.display; letterSpacing = 0.12f
            setPadding(0, 0, 0, dp(10))
        })

        header?.let { v -> (v.parent as? ViewGroup)?.removeView(v); panel.addView(v, LinearLayout.LayoutParams(-1, -2)) }

        val content = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL }
        msg?.let { m -> content.addView(TextView(act).apply { text = m; textSize = 14.5f; setTextColor(Theme.text); setLineSpacing(0f, 1.15f); setTextIsSelectable(true); setPadding(0, 0, 0, dp(8)) }) }
        body?.let { v -> (v.parent as? ViewGroup)?.removeView(v); content.addView(v, LinearLayout.LayoutParams(-1, -2)) }
        labels?.forEachIndexed { i, l ->
            content.addView(TextView(act).apply {
                text = l; textSize = 14f; typeface = Fonts.medium; setTextColor(Theme.text); background = bg(Theme.cardAlt, 10)
                setPadding(dp(14), dp(12), dp(14), dp(12)); isClickable = true
                setOnClickListener { d.dismiss(); onItem?.invoke(i) }
            }, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(6) })
        }
        val maxBody = if (tallMode) maxOf(dp(160), minOf((screen.heightPixels * 0.56f).toInt(), screen.heightPixels - dp(330))) else (screen.heightPixels * 0.55f).toInt()
        val scroll = MaxScroll(act, maxBody).apply { addView(content); isVerticalScrollBarEnabled = false }
        panel.addView(scroll, LinearLayout.LayoutParams(-1, -2))

        if (buttons.isNotEmpty()) {
            val column = buttons.size > 2 || buttons.sumOf { it.label.length } > 26
            val row = LinearLayout(act).apply { orientation = if (column) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL; gravity = Gravity.END; setPadding(0, dp(12), 0, 0) }
            for (b in buttons) {
                val btn = Button(act).apply {
                    text = b.label; isAllCaps = false; textSize = 13.5f; typeface = Fonts.semibold; stateListAnimator = null
                    minHeight = 0; minimumHeight = 0; minWidth = 0; minimumWidth = 0
                    when (b.kind) {
                        0 -> { setTextColor(Theme.bg); background = bg(Theme.accent, 10, Theme.accent) }
                        1 -> { setTextColor(Theme.danger); background = bg(Color.TRANSPARENT, 10, Theme.danger) }
                        else -> { setTextColor(Theme.textDim); background = bg(Color.TRANSPARENT, 10) }
                    }
                    setPadding(dp(18), dp(10), dp(18), dp(10))
                    setOnClickListener { d.dismiss(); b.cb?.invoke() }
                }
                val lp = if (column) LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) } else LinearLayout.LayoutParams(-2, -2).apply { leftMargin = dp(8) }
                row.addView(btn, lp)
            }
            panel.addView(row, LinearLayout.LayoutParams(-1, -2))
        }

        d.setContentView(panel)
        d.window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setLayout((screen.widthPixels * 0.92f).toInt(), WindowManager.LayoutParams.WRAP_CONTENT)
            setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        }
        if (stickyMode) { d.setCancelable(false); d.setCanceledOnTouchOutside(false) }
        d.setOnCancelListener { onCancelCb?.invoke() }
        d.setOnDismissListener { if (current === d) current = null; if (sticky === d) sticky = null }
        d.show()
        current = d
        if (stickyMode) sticky = d
        return d
    }
}
