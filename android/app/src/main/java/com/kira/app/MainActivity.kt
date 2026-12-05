package com.kira.app

import android.Manifest
import android.app.Activity
import android.app.KeyguardManager
import android.content.ComponentName
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject

/** KIRA HUD: glowing core, chat, approvals, and panels. Built in code on purpose (no libraries, nothing to configure). */
/** v5.7: no first word from the server after this long, the answer comes from the phone's offline brain instead (longer when the server already said it is running a tool). */
private const val SLOW_ANSWER_MS = 10_000L
private const val SLOW_TOOL_MS = 25_000L

class MainActivity : Activity() {
    companion object { @Volatile var visible = false; private const val CAMERA_REQ = 80; private const val REQ_BACKUP_SAVE = 81; private const val REQ_BACKUP_LOAD = 82 }

    private lateinit var store: Store
    private lateinit var core: CoreView
    private lateinit var log: LinearLayout
    private lateinit var logScroll: ScrollView
    private lateinit var approvals: LinearLayout
    private lateinit var status: TextView
    private lateinit var stateLine: TextView
    private lateinit var lastLine: TextView
    private lateinit var briefLine: TextView
    @Volatile private var briefs: List<String> = emptyList()
    private var briefIdx = 0
    private lateinit var menuB: ImageView
    private lateinit var homeView: View
    private lateinit var chatView: View
    private lateinit var pill: LinearLayout
    private var chatMode = false
    private lateinit var input: EditText
    private lateinit var speaker: Speaker
    private var recognizer: SpeechRecognizer? = null
    private var meeting: MeetingRecorder? = null
    private var lang = "en-IN" // default English; saved in Store.lang
    // v3.4: Boss can speak Hindi, English or another Indian language; KIRA's server understands all of them
    private val langList = listOf("hi-IN" to "\u0939\u093F\u0902", "en-IN" to "EN", "pa-IN" to "PA", "mr-IN" to "MR", "bn-IN" to "BN", "gu-IN" to "GU", "ta-IN" to "TA", "te-IN" to "TE", "kn-IN" to "KN", "ml-IN" to "ML", "ur-IN" to "UR")
    private fun nextLang() { val i = langList.indexOfFirst { it.first == lang }; lang = langList[(i + 1) % langList.size].first; store.lang = lang }
    private fun langLabel(): String = langList.firstOrNull { it.first == lang }?.second ?: "EN"
    private var live: LiveClient? = null
    private lateinit var micB: ImageView
    private lateinit var stopB: ImageView
    private lateinit var voiceB: ImageView
    private var forceOnline = false // offline speech pack missing: listen online (set once, for this run)
    private var lastWarm = 0L
    private var lastHeavy = 0L
    /** Continuous conversation: after KIRA finishes speaking, the mic opens again by itself until Boss presses Stop. */
    @Volatile private var convo = false
    @Volatile private var listening = false
    @Volatile private var inflight = 0
    @Volatile private var reqGen = 0 // bumped by Stop: an answer that arrives later is shown but not spoken
    private var emptyStreak = 0
    @Volatile private var listenGen = 0 // bumped on every new/cancelled listen: callbacks of an old recogniser are ignored
    private var srvRetry = 0 // consecutive transient recogniser failures (error 11 etc.), reset on a good session
    private var pendingBackup: String? = null

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun locked() = (getSystemService(KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked
    /** Runs on the screen thread, but not after the screen is gone (a late popup used to crash the app). */
    private fun ui(block: () -> Unit) = runOnUiThread { if (!isFinishing && !isDestroyed) block() }
    private var cameraUri: Uri? = null

    private fun c(hex: String) = Color.parseColor(hex)
    /** v5.1: small spring "press" so every tap feels alive (skipped when the phone has animations off). */
    private fun View.press(onClick: () -> Unit) = setOnClickListener {
        animate().scaleX(.93f).scaleY(.93f).setDuration(70).withEndAction { animate().scaleX(1f).scaleY(1f).setDuration(220).setInterpolator(android.view.animation.OvershootInterpolator(2.2f)).start() }.start()
        onClick()
    }
    private val medium: Typeface by lazy { Typeface.create("sans-serif-medium", Typeface.NORMAL) }

    private fun roundBg(fill: Int, radius: Int = 6, stroke: Int = 0, oval: Boolean = false) = GradientDrawable().apply {
        if (oval) setShape(GradientDrawable.OVAL) else setCornerRadius(dp(radius).toFloat())
        setColor(fill)
        if (stroke != 0) setStroke(dp(1), stroke)
    }

    /** kind 0 = filled violet, kind 1 = red outline (reject). */
    private fun btn(label: String, kind: Int = 0, onClick: () -> Unit) = Button(this).apply {
        text = label; isAllCaps = false; textSize = 13f; stateListAnimator = null
        minHeight = 0; minimumHeight = 0; minWidth = 0; minimumWidth = 0
        if (kind == 1) { setTextColor(c("#F87171")); background = roundBg(Color.TRANSPARENT, 12, c("#F87171")) }
        else { setTextColor(Color.WHITE); background = roundBg(c("#7B6CFF"), 12) }
        setPadding(dp(18), dp(8), dp(18), dp(8)); typeface = medium; press(onClick)
    }

    private fun icon(res: Int, tint: Int, size: Int = 18) = resources.getDrawable(res, theme).mutate().apply { setTint(tint); setBounds(0, 0, dp(size), dp(size)) }

    /** Round button with a vector icon (v5.3 look: line icons instead of emoji). */
    private fun iconBtn(res: Int, fill: Int, desc: String, onClick: () -> Unit) = ImageView(this).apply {
        setImageResource(res); setColorFilter(Color.WHITE); scaleType = ImageView.ScaleType.CENTER_INSIDE; contentDescription = desc
        setPadding(dp(9), dp(9), dp(9), dp(9)); background = roundBg(fill, oval = true); isClickable = true; press(onClick)
    }

    private fun chip(label: String, iconRes: Int, onClick: () -> Unit) = TextView(this).apply {
        text = label; textSize = 13f; setTextColor(Theme.text); gravity = Gravity.CENTER_VERTICAL; typeface = medium
        setCompoundDrawablesRelative(icon(iconRes, c("#38BDF8")), null, null, null); compoundDrawablePadding = dp(7)
        background = roundBg(c("#141826"), 20, Theme.border)
        setPadding(dp(14), dp(9), dp(14), dp(9)); isClickable = true; press(onClick)
    }

    private fun roundBtn(label: String, fill: Int, onClick: () -> Unit) = TextView(this).apply {
        text = label; textSize = 18f; gravity = Gravity.CENTER; setTextColor(Color.WHITE)
        background = roundBg(fill, oval = true); isClickable = true; press(onClick)
    }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        store = Store(this)
        lang = store.lang
        speaker = Speaker.get(this)
        bg { OwnVoice.installBundled(this) } // v5.8.2: built-in own voice, copied once
        speaker.onDone = { ui { core.state = CoreView.State.IDLE; renderConvo(); resumeConvo() } }
        Notifs.channels(this)
        NetWatch.register(this)

        window.statusBarColor = c("#05060A"); window.navigationBarColor = c("#05060A")
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(c("#05060A")); setPadding(dp(14), dp(28), dp(14), dp(12)) }
        root.setOnApplyWindowInsetsListener { v, ins ->
            if (Build.VERSION.SDK_INT >= 35) { // Android 15 draws edge-to-edge and does not lift the screen for the keyboard: add the bars and the keyboard height ourselves
                val bars = ins.getInsets(android.view.WindowInsets.Type.systemBars()); val ime = ins.getInsets(android.view.WindowInsets.Type.ime())
                v.setPadding(dp(14), bars.top + dp(8), dp(14), maxOf(bars.bottom, ime.bottom) + dp(10))
            } else v.setPadding(dp(14), ins.systemWindowInsetTop + dp(8), dp(14), ins.systemWindowInsetBottom + dp(10))
            ins
        }

        // ---- v5.8 home screen, inspired by Motorola Qira: clean header, one gradient banner with a small live orb, big 2x2 cards, a floating pill bar.
        // The old screen (12 chips + a big globe + chat) is now two views: HOME (banner, cards, pill bar) and CHAT (bubbles, approvals, typing box).
        root.background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Theme.bg, Theme.bg, Theme.bgEnd))
        window.statusBarColor = Theme.bg; window.navigationBarColor = Theme.bgEnd
        val title = TextView(this).apply {
            text = "KIRA"; setTextColor(Color.WHITE); textSize = 20f; typeface = Typeface.DEFAULT_BOLD; letterSpacing = 0.25f; gravity = Gravity.CENTER
            setShadowLayer(18f, 0f, 0f, c("#7B6CFF"))
        }
        menuB = ImageView(this).apply {
            setImageResource(R.drawable.ic_gear); setColorFilter(Theme.text); scaleType = ImageView.ScaleType.CENTER_INSIDE; contentDescription = "Settings"
            setPadding(dp(9), dp(9), dp(9), dp(9)); background = roundBg(Theme.card, oval = true, stroke = Theme.border); isClickable = true
            press { if (chatMode) showChat(false) else settings() }
        }
        voiceB = iconBtn(R.drawable.ic_speaker, Theme.accent, "Awaaz mein jawab ON/OFF") { toggleVoice() }
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        head.addView(menuB, LinearLayout.LayoutParams(dp(40), dp(40)))
        head.addView(title, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        head.addView(voiceB, LinearLayout.LayoutParams(dp(40), dp(40)))

        // Banner: the small orb (CoreView) + what KIRA is doing + KIRA's last answer + the status line. Tap = start talking.
        core = CoreView(this)
        stateLine = TextView(this).apply { text = "Haan Boss, bolo"; setTextColor(Color.WHITE); textSize = 19f; typeface = Typeface.DEFAULT_BOLD }
        lastLine = TextView(this).apply { text = "Likho ya bolo, main sun rahi hoon."; setTextColor(c("#E6E2FF")); textSize = 13.5f; maxLines = 3; ellipsize = android.text.TextUtils.TruncateAt.END; setPadding(0, dp(4), 0, dp(4)) }
        briefLine = TextView(this).apply { setTextColor(Color.WHITE); textSize = 12.5f; typeface = medium; maxLines = 2; ellipsize = android.text.TextUtils.TruncateAt.END; visibility = View.GONE; setPadding(0, 0, 0, dp(4)) }
        status = TextView(this).apply { setTextColor(c("#CFC8FF")); textSize = 11f; maxLines = 2; ellipsize = android.text.TextUtils.TruncateAt.END }
        core.onState = { st ->
            stateLine.text = when (st) {
                CoreView.State.IDLE -> "Haan Boss, bolo"; CoreView.State.LISTENING -> "Sun rahi hoon..."
                CoreView.State.THINKING -> "Soch rahi hoon..."; CoreView.State.SPEAKING -> "Bol rahi hoon..."
            }
        }
        val bannerText = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; addView(stateLine); addView(lastLine); addView(briefLine); addView(status) }
        val banner = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(Theme.accent, Theme.accent2)).apply { cornerRadius = dp(26).toFloat() }
            setPadding(dp(14), dp(16), dp(18), dp(16)); isClickable = true; press { toggleConvo() }
            addView(core, LinearLayout.LayoutParams(dp(84), dp(84)).apply { rightMargin = dp(12) })
            addView(bannerText, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        }

        // 2x2 cards (rounded, thin border, one icon + two lines). The rest of the old chips live behind "Aur".
        fun card(label: String, sub: String, ic: Int, onClick: () -> Unit) = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER
            background = roundBg(Theme.card, 24, Theme.border); setPadding(dp(10), dp(12), dp(10), dp(12)); isClickable = true; press(onClick)
            addView(ImageView(this@MainActivity).apply { setImageResource(ic); setColorFilter(Theme.accentSoft); scaleType = ImageView.ScaleType.CENTER_INSIDE }, LinearLayout.LayoutParams(dp(38), dp(38)))
            addView(TextView(this@MainActivity).apply { text = label; setTextColor(Theme.text); textSize = 15.5f; typeface = Typeface.DEFAULT_BOLD; gravity = Gravity.CENTER; setPadding(0, dp(8), 0, 0) })
            addView(TextView(this@MainActivity).apply { text = sub; setTextColor(Theme.textDim); textSize = 11.5f; gravity = Gravity.CENTER; maxLines = 2 })
        }
        val cardLp = { first: Boolean -> LinearLayout.LayoutParams(0, dp(136), 1f).apply { if (first) rightMargin = dp(6) else leftMargin = dp(6) } }
        val row1 = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        row1.addView(card("Dashboard", "Sab kuch ek jagah", R.drawable.ic_dash) { openDash() }, cardLp(true))
        row1.addView(card("Mail & Portfolio", "Mail, stocks, feed", R.drawable.ic_chart) { mailPortfolioMenu() }, cardLp(false))
        val row2 = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        row2.addView(card("Chat History", "Purani baatein", R.drawable.ic_chat) { showChat(true) }, cardLp(true))
        row2.addView(card("Aur", "YouTube, WhatsApp, Meeting, Backup", R.drawable.ic_note) { moreMenu() }, cardLp(false))
        val home = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, dp(14), 0, dp(90)) }
        home.addView(banner, LinearLayout.LayoutParams(-1, -2))
        home.addView(row1, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(14) })
        home.addView(row2, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(12) })
        homeView = ScrollView(this).apply { addView(home); isVerticalScrollBarEnabled = false }

        // CHAT: the bubbles and the typing box
        log = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(2), dp(6), dp(2), dp(6)) }
        logScroll = ScrollView(this).apply { addView(log); isVerticalScrollBarEnabled = false }
        approvals = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        input = EditText(this).apply {
            hint = "Likho ya bolo..."; setHintTextColor(c("#6F7889")); setTextColor(Color.WHITE); textSize = 15f
            setBackgroundColor(Color.TRANSPARENT); inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES; maxLines = 3
        }
        val sendB = iconBtn(R.drawable.ic_send, Theme.accent, "Bhejo") { val t = input.text.toString().trim(); if (t.isNotEmpty()) { input.setText(""); ask(t) } }
        micB = iconBtn(R.drawable.ic_mic, c("#38BDF8"), "Mic: continuous baat") { toggleConvo() }.apply { setOnLongClickListener { nextLang(); toast("Bhasha: $lang"); true } }
        stopB = iconBtn(R.drawable.ic_stop, c("#EF4444"), "Stop: mic aur awaaz band") { stopAll("Roka: mic aur awaaz band") }.apply { alpha = .45f }
        val langB = roundBtn(langLabel(), Theme.card) { }.apply {
            textSize = 12f; typeface = Typeface.DEFAULT_BOLD; setTextColor(Theme.accentSoft); background = roundBg(Theme.card, 20, Theme.border, false)
            setOnClickListener { nextLang(); text = langLabel(); toast("Bolne ki bhasha: $lang") }
        }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            background = roundBg(Theme.card, 24, Theme.accent); setPadding(dp(16), dp(4), dp(6), dp(4))
        }
        bar.addView(input, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(langB, LinearLayout.LayoutParams(dp(34), dp(34)).apply { rightMargin = dp(4) })
        bar.addView(micB, LinearLayout.LayoutParams(dp(40), dp(40)).apply { rightMargin = dp(4) })
        bar.addView(stopB, LinearLayout.LayoutParams(dp(40), dp(40)).apply { rightMargin = dp(4) })
        bar.addView(sendB, LinearLayout.LayoutParams(dp(40), dp(40)))
        chatView = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; visibility = View.GONE
            addView(approvals)
            addView(logScroll, LinearLayout.LayoutParams(-1, 0, 1f))
            addView(bar, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) })
        }

        // Floating pill bar (like Qira): Chat | Mic | Live | Photo | Camera. The five everyday actions, one thumb, no scrolling.
        fun pillBtn(ic: Int, desc: String, fill: Int, onClick: () -> Unit) = ImageView(this).apply {
            setImageResource(ic); setColorFilter(Color.WHITE); scaleType = ImageView.ScaleType.CENTER_INSIDE; contentDescription = desc
            setPadding(dp(11), dp(11), dp(11), dp(11)); background = roundBg(fill, oval = true); isClickable = true; press(onClick)
        }
        pill = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER; elevation = dp(8).toFloat()
            background = roundBg(c("#0D0F16"), 32, c("#2A2F44")); setPadding(dp(8), dp(8), dp(8), dp(8))
            addView(pillBtn(R.drawable.ic_chat, "Chat", Theme.cardAlt) { showChat(true) }, LinearLayout.LayoutParams(dp(48), dp(48)).apply { rightMargin = dp(8) })
            addView(pillBtn(R.drawable.ic_mic, "Bolo", Theme.accent) { toggleConvo() }, LinearLayout.LayoutParams(dp(56), dp(56)).apply { rightMargin = dp(8) })
            addView(pillBtn(R.drawable.ic_live, "Live voice", Theme.cardAlt) { toggleLive() }, LinearLayout.LayoutParams(dp(48), dp(48)).apply { rightMargin = dp(8) })
            addView(pillBtn(R.drawable.ic_photo, "Photo / PDF", Theme.cardAlt) { pickMedia() }, LinearLayout.LayoutParams(dp(48), dp(48)).apply { rightMargin = dp(8) })
            addView(pillBtn(R.drawable.ic_camera, "Camera", Theme.cardAlt) { takePhoto() }, LinearLayout.LayoutParams(dp(48), dp(48)))
        }

        val stage = android.widget.FrameLayout(this)
        stage.addView(homeView, android.widget.FrameLayout.LayoutParams(-1, -1))
        stage.addView(chatView, android.widget.FrameLayout.LayoutParams(-1, -1))
        stage.addView(pill, android.widget.FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { bottomMargin = dp(6) })
        root.addView(head)
        root.addView(stage, LinearLayout.LayoutParams(-1, 0, 1f).apply { topMargin = dp(8) })
        // v5.8: the banner shows one of today's short lines (next task, kharcha, reminder), changing every 6 seconds
        fun rotate() {
            core.postDelayed({
                val b = briefs
                if (b.isNotEmpty()) { briefIdx = (briefIdx + 1) % b.size; briefLine.text = b[briefIdx]; briefLine.visibility = View.VISIBLE } else briefLine.visibility = View.GONE
                if (!isFinishing && !isDestroyed) rotate()
            }, 6000)
        }
        rotate()
        setContentView(root)
        renderVoice()

        // Ask for permissions FIRST and open the pairing popup only afterwards, so the two popups never fight for the screen.
        val need = buildList { add(Manifest.permission.RECORD_AUDIO); add(Manifest.permission.ACCESS_FINE_LOCATION); add(Manifest.permission.ACCESS_COARSE_LOCATION); if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS) }
            .filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (need.isEmpty()) afterPermissions() else requestPermissions(need.toTypedArray(), 1)
    }


    /** v5.8: HOME (banner, cards, pill bar) or CHAT (bubbles, approvals, typing box). Back from chat returns home. */
    private fun showChat(on: Boolean) {
        chatMode = on
        homeView.visibility = if (on) View.GONE else View.VISIBLE
        chatView.visibility = if (on) View.VISIBLE else View.GONE
        pill.visibility = if (on) View.GONE else View.VISIBLE
        menuB.setImageResource(if (on) R.drawable.ic_back else R.drawable.ic_gear); menuB.contentDescription = if (on) "Wapas" else "Settings"
        if (on) scrollDown()
    }
    override fun onBackPressed() { if (chatMode) showChat(false) else super.onBackPressed() }

    private fun mailPortfolioMenu() {
        val opts = listOf<Pair<String, () -> Unit>>("Mail" to { panel("Mail", "/mail") }, "Portfolio" to { panel("Portfolio", "/portfolio") }, "Feed" to { panel("Feed", "/feed") })
        Hud(this).title("Mail & Portfolio").items(opts.map { it.first }) { i -> opts[i].second() }.negative("Band karo").show()
    }

    private fun moreMenu() {
        val opts = listOf<Pair<String, () -> Unit>>(
            "YouTube upload" to { ytFlow() }, "WhatsApp" to { whatsApp() }, "Meeting record" to { toggleMeeting() },
            "Photo / PDF" to { pickMedia() }, "Camera" to { takePhoto() }, "Backup" to { backupDialog() }, "Settings" to { settings() },
        )
        Hud(this).title("Aur").items(opts.map { it.first }) { i -> opts[i].second() }.negative("Band karo").show()
    }

    private fun afterPermissions() {
        Where.sync(this)
        if (store.token.isEmpty()) pair() else addBubble("Namaste Boss. Likho ya bolo, main sun rahi hoon.", false)
    }

    override fun onRequestPermissionsResult(req: Int, perms: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(req, perms, results)
        if (req == 1) afterPermissions()
        if (req == 3) toast(if (results.isNotEmpty() && results[0] == PackageManager.PERMISSION_GRANTED) "Ab 'Rahul ko call karo' bina net ke bhi chalega" else "Contacts ki permission nahi mili")
    }

    override fun onResume() {
        super.onResume(); visible = true
        Api.warm(this) // opens the server connection now, so the first message does not wait for it
        WaStore.ensureBound(this) // reconnect the WhatsApp reader if Android dropped it
        Where.sync(this)
        refresh()
        val asked = intent?.getBooleanExtra("listen", false) == true || intent?.action == Intent.ACTION_ASSIST || intent?.action == Intent.ACTION_VOICE_COMMAND // v5.8.1: also when Android calls KIRA as the digital assistant
        if (asked) { intent.removeExtra("listen"); intent.action = Intent.ACTION_MAIN; convo = true; emptyStreak = 0; renderConvo(); listen() }
        if (intent?.getBooleanExtra("ytgo", false) == true) { intent.removeExtra("ytgo"); ytContinue() }
    }
    override fun onPause() { visible = false; if (convo || listening) stopAll(); live?.stop(); if (live != null) MicService.resumeMic(); super.onPause() } // Live mic is only on while the app is on screen
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); intent = i }
    override fun onDestroy() { listenGen++; speaker.onDone = null; Hud.dismissCurrent(); recognizer?.destroy(); meeting?.stop(); Notifs.clearOngoing(this); super.onDestroy() }

    private fun toast(t: String) = Toast.makeText(this, t, Toast.LENGTH_SHORT).show()
    private fun append(t: String) {
        val mine = t.startsWith("Boss:")
        addBubble(t.removePrefix("Boss:").removePrefix("KIRA:").trim(), mine)
    }

    /** The answer that is still being written (word by word from /chat/stream). Replaced by the final bubble. */
    private var liveBubble: TextView? = null
    private fun showLive(t: String) {
        if (t.isBlank()) { clearLive(); return }
        val b = liveBubble ?: addBubble(t, false).also { liveBubble = it }
        b.text = t
        lastLine.text = t
        scrollDown()
    }
    private fun clearLive() { liveBubble?.let { log.removeView(it) }; liveBubble = null; liveText = "" }

    /** Words arrive many times a second. Redrawing the whole chat for each one made the app crawl, so the text is drawn at most every 70 ms (the newest text always wins). */
    private var liveText = ""
    private var livePosted = false
    private fun showLiveSoon(t: String) {
        liveText = t
        if (livePosted) return
        livePosted = true
        logScroll.postDelayed({ livePosted = false; if (!isFinishing && !isDestroyed) showLive(liveText) }, 70)
    }

    /** One scroll to the bottom per 40 ms, however many bubbles or words came in. scrollTo (not fullScroll): fullScroll also moves the keyboard focus to the chat, which could pull it away from the typing box while an answer streams in. */
    private var scrollPending = false
    private fun scrollDown() {
        if (scrollPending) return
        scrollPending = true
        logScroll.postDelayed({ scrollPending = false; logScroll.scrollTo(0, log.height) }, 40)
    }

    private fun addBubble(body: String, mine: Boolean): TextView {
        if (!mine && body.isNotBlank()) lastLine.text = body // v5.8: the home banner shows KIRA's latest answer
        val bubble = TextView(this).apply {
            text = body; textSize = 15f; setTextColor(Color.WHITE)
            maxWidth = (resources.displayMetrics.widthPixels * 0.8f).toInt()
            background = if (mine) roundBg(c("#3B31B8"), 8, c("#7B6CFF")) else roundBg(Theme.card, 8, c("#FBBF24"))
            setPadding(dp(14), dp(10), dp(14), dp(10))
        }
        log.addView(bubble, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            gravity = if (mine) Gravity.END else Gravity.START; bottomMargin = dp(8)
        })
        // The chat used to grow without limit: hundreds of views made every new word slower. Only the newest 80 stay (an approval card that is still waiting is never removed).
        var i = 0
        while (log.childCount > 80 && i < log.childCount) { val v = log.getChildAt(i); if (cards.containsValue(v)) i++ else log.removeViewAt(i) }
        scrollDown()
        return bubble
    }

    private fun refresh() {
        val online = Net.online(this)
        val label = (if (store.token.isEmpty()) "Pair nahi hua" else if (online) "Online" else "OFFLINE") + (if (locked()) "  |  LOCKED" else "")
        ui { status.text = label } // refresh() is also called from background threads
        if (store.token.isEmpty()) return
        if (!online) return // everything below needs the internet; phone-only commands and offline notes still work
        OutboxSync.run(this)
        // Entries written offline (kharcha, task, paani ...) are saved on the server now, and the offline copy of tasks/habits/kharcha is refreshed.
        // This heavier part runs at most once a minute, so it does not slow down every answer.
        val now = System.currentTimeMillis()
        if (now - lastHeavy > 60_000) {
            lastHeavy = now
            Push.register(this)
            OfflineQueue.sync(this) { msg -> ui { append("KIRA: $msg") } }
            PendingMeetings.upload(this) { msg -> ui { append("KIRA: $msg") } }
            OfflineCache.refresh(this, locked())
            bg { try { // banner lines (own thread: refresh() may run on the screen thread)
                val st = Api.call(this, "GET", "/state").json?.optJSONObject("brief")
                if (st != null) {
                    val out = ArrayList<String>()
                    st.optString("task", "").takeIf { it.isNotEmpty() && it != "null" }?.let { out.add("Agla task: $it") }
                    if (st.has("spent_today") && !st.isNull("spent_today")) out.add("Aaj ka kharcha: Rs ${st.optInt("spent_today")}")
                    st.optJSONObject("reminder")?.let { out.add("Reminder: ${it.optString("text")} (${it.optString("due")})") }
                    briefs = out
                    ui { if (out.isNotEmpty() && briefLine.visibility != View.VISIBLE) { briefLine.text = out[0]; briefLine.visibility = View.VISIBLE } }
                }
            } catch (_: Exception) { } }
        }
        bg {
            val r = Api.call(this, "GET", "/approvals")
            val arr = r.json?.optJSONArray("pending")
            if (!r.ok) return@bg // no answer: keep what is on screen
            ui {
                val ids = HashSet<String>()
                if (arr != null) for (i in 0 until arr.length()) ids.add(arr.getJSONObject(i).optString("id"))
                for (id in cards.keys.filter { it !in ids }) cards.remove(id)?.let { v -> (v.parent as? ViewGroup)?.removeView(v) } // decided or expired elsewhere
                addApprovals(arr, false)
            }
        }
    }

    /** Approval cards by action id: removed as soon as Boss decides, and never shown twice. */
    private val cards = HashMap<String, View>()

    /** inline = the card sits inside the chat, right under KIRA's answer (Boss sees the exact content and Approve / Reject in the same place). */
    private fun addApproval(p: JSONObject, inline: Boolean = false) {
        val id = p.optString("id")
        if (id.isEmpty() || cards.containsKey(id)) return
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; background = roundBg(Theme.cardAlt, 16, c("#FBBF24")); setPadding(dp(14), dp(12), dp(14), dp(12)) }
        box.addView(TextView(this).apply { text = "APPROVAL CHAHIYE"; setTextColor(c("#FBBF24")); textSize = 11f; typeface = Typeface.DEFAULT_BOLD; letterSpacing = 0.15f })
        box.addView(TextView(this).apply { text = p.optString("preview"); setTextColor(Theme.text); textSize = 14f; setPadding(0, dp(4), 0, dp(8)); setTextIsSelectable(true) })
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        row.addView(btn("Approve") { decide(id, "approve") }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { rightMargin = dp(8) })
        row.addView(btn("Reject", 1) { decide(id, "reject") })
        box.addView(row)
        cards[id] = box
        if (inline) {
            log.addView(box, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) })
            scrollDown()
        } else approvals.addView(box, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) })
        if (!chatMode) showChat(true) // an approval card must be seen: open the chat
    }

    private fun addApprovals(arr: JSONArray?, inline: Boolean) {
        if (arr != null) for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { addApproval(it, inline) }
    }

    private fun setCardEnabled(id: String, on: Boolean) {
        val box = cards[id] as? LinearLayout ?: return
        for (i in 0 until box.childCount) (box.getChildAt(i) as? LinearLayout)?.let { r -> for (j in 0 until r.childCount) r.getChildAt(j).isEnabled = on }
    }

    private fun decide(id: String, verb: String) {
        setCardEnabled(id, false) // a double tap cannot send twice
        bg {
            val r = Api.call(this, "POST", "/approvals/$id/$verb", JSONObject().put("locked", locked()))
            ui {
                if (r.code != 0) cards.remove(id)?.let { v -> (v.parent as? ViewGroup)?.removeView(v) } else setCardEnabled(id, true)
                append("KIRA: " + r.say.ifEmpty { "Network nahi mila, Boss. Dobara dabao." })
            }
            OutboxSync.run(this)
            refresh()
        }
    }

    /** Shows and speaks an answer the phone worked out by itself (OfflineBrain). */
    private fun showReply(r: OReply) {
        append("KIRA: ${r.say}")
        val talk = if (lang.startsWith("en")) r.say else r.spoken
        if (talk.isNotEmpty() && store.voiceOn) { core.state = CoreView.State.SPEAKING; speaker.say(talk) } else { core.state = CoreView.State.IDLE; resumeConvo() }
    }

    private fun offlineReply(text: String, serverSlow: Boolean = false) {
        val r = try { OfflineBrain.fallback(this, text, serverSlow && Net.online(this)) } catch (e: Exception) { OReply("Boss, ye abhi offline nahi ho paya.", "बॉस, ये अभी ऑफलाइन नहीं हो पाया।") }
        ui { showReply(r) }
    }

    /**
     * Order: 1) what the phone can do alone (alarm, timer, torch, volume, call by name, maths ... works with no internet and no pairing),
     * 2) the server (AI, mail, notes ...), 3) if there is no internet or the server cannot be reached: the offline fallback
     * (reminders as phone alarms, entries saved for later, the last copy of tasks/kharcha read out, or a clear "needs internet").
     */
    private fun ask(text: String) {
        append("Boss: $text")
        core.state = CoreView.State.THINKING
        val online = Net.online(this)
        val gen = reqGen
        inflight++
        bg {
          try {
            val local = try { OfflineBrain.tryLocal(this, text, online) } catch (e: Exception) { null }
            if (local != null) { ui { showReply(local) }; return@bg }
            if (store.token.isEmpty() && online) { ui { core.state = CoreView.State.IDLE; pair() }; return@bg }
            if (!online || store.token.isEmpty()) { offlineReply(text); return@bg }
            val body = Where.attach(this, JSONObject().put("text", text).put("locked", locked()))
            // v5.0: the answer is written word by word (/chat/stream). Approval cards arrive inside the same chat, with the exact content and the buttons.
            val acc = StringBuilder()
            var fin: JSONObject? = null
            // Speak while writing (fast voice, ANY language): each finished sentence goes to the voice at once, so KIRA starts talking after the first sentence.
            // v5.6: this used to be English only, so Hindi/Hinglish answers were spoken only after the whole reply (and its spoken copy) was written. Speaker picks the Hindi voice by itself when a sentence has Devanagari.
            // v5.7: also with the natural server voice (fast voice OFF): sentences are fetched from /tts as they are written and played in order. Longer pieces there (fewer /tts calls, smoother voice).
            val canStream = store.voiceOn
            val serverVoice = !store.fastVoice || store.voiceLock || (store.ownVoice && OwnVoice.ready(this))
            val minChunk = if (serverVoice) 40 else 12
            // v5.7 watchdog: no first word from the server in 10 s (25 s once it says it runs a tool) -> cancel the stream and answer offline
            val started = System.currentTimeMillis()
            val gotAnswer = java.util.concurrent.atomic.AtomicBoolean(false)
            val toolSeen = java.util.concurrent.atomic.AtomicBoolean(false)
            val timedOut = java.util.concurrent.atomic.AtomicBoolean(false)
            val streamDone = java.util.concurrent.atomic.AtomicBoolean(false)
            val callRef = java.util.concurrent.atomic.AtomicReference<okhttp3.Call?>(null)
            fun watch() {
                core.postDelayed({
                    if (streamDone.get() || gotAnswer.get() || gen != reqGen) return@postDelayed
                    val limit = if (toolSeen.get()) SLOW_TOOL_MS else SLOW_ANSWER_MS
                    if (System.currentTimeMillis() - started >= limit) { timedOut.set(true); callRef.get()?.cancel() } else watch()
                }, 1000)
            }
            watch()
            var streaming = false
            var streamed = 0
            var httpCode = Api.stream(this, "/chat/stream", body, { callRef.set(it) }) { ev, d ->
                when (ev) {
                    "delta" -> {
                        gotAnswer.set(true)
                        acc.append(d.optString("t")); val so = acc.toString()
                        if (gen == reqGen) ui { showLiveSoon(so) }
                        if (canStream && gen == reqGen) {
                            var cut = -1
                            for (i in so.length - 1 downTo streamed) {
                                val ch = so[i]
                                if (ch == '!' || ch == '?' || ch == '\n' || ch == '\u0964' || (ch == '.' && i + 1 < so.length && so[i + 1].isWhitespace())) { cut = i; break }
                            }
                            if (cut >= streamed && cut + 1 - streamed >= minChunk) {
                                val chunk = so.substring(streamed, cut + 1); streamed = cut + 1
                                val first = !streaming; streaming = true
                                ui { if (gen == reqGen) { if (first) { speaker.streamBegin(serverVoice); core.state = CoreView.State.SPEAKING }; speaker.streamAdd(chunk) } }
                            }
                        }
                    }
                    "reset" -> { acc.setLength(0); streamed = 0; if (streaming) { streaming = false; ui { speaker.stop() } }; ui { clearLive() } }
                    "status" -> { val kind = d.optString("type"); if (kind == "tool") toolSeen.set(true); ui { status.text = if (kind == "tool") "KIRA: kaam kar rahi hoon..." else if (kind == "check") "KIRA: dobara check kar rahi hoon..." else "KIRA: soch rahi hoon..." } }
                    "final" -> { gotAnswer.set(true); fin = d }
                }
            }
            streamDone.set(true)
            if (timedOut.get() && fin == null) { // the server was too slow: the offline brain answers (unless Boss pressed Stop meanwhile)
                if (gen != reqGen) return@bg
                ui { clearLive(); toast("Server jawab dene mein der kar raha hai, offline jawab de rahi hoon") }
                offlineReply(text, serverSlow = true); return@bg
            }
            var j: JSONObject? = fin
            if (j == null && httpCode != 401) { // the stream did not work: the plain /chat gives the same answer in one piece
                if (streaming) { streaming = false; ui { speaker.stop() } }
                ui { clearLive() }
                val r = Api.call(this, "POST", "/chat", body)
                // code 0 = the request never got through; 502-504 = Cloudflare could not reach the Worker. Both: use the offline fallback.
                if (r.code == 0 || r.code in 502..504) { offlineReply(text, serverSlow = true); return@bg }
                httpCode = r.code
                j = if (r.ok) r.json else null
            }
            val say = j?.optString("say").orEmpty().ifEmpty { if (httpCode == 401) "Pairing hat gaya hai. Dobara pair karo." else "Network ya server ka masla hai, Boss." }
            val spoken = j?.optString("spoken").orEmpty().ifEmpty { say }
            val pend = j?.optJSONArray("pending")
            ui {
                clearLive()
                append("KIRA: $say")
                addApprovals(pend, true)
                if (gen != reqGen) core.state = CoreView.State.IDLE // Boss pressed Stop meanwhile: the text is shown, KIRA stays quiet
                else if (!store.voiceOn) { core.state = CoreView.State.IDLE; resumeConvo() } // voice mode OFF: text only
                else if (streaming) { // the rest of the answer after the last spoken sentence
                    val all = acc.toString(); val tail = if (streamed < all.length) all.substring(streamed).trim() else ""
                    if (tail.isNotEmpty()) speaker.streamAdd(tail)
                    speaker.streamEnd()
                }
                else if (say.isNotEmpty()) { core.state = CoreView.State.SPEAKING; speaker.say(spoken) } else { core.state = CoreView.State.IDLE; resumeConvo() }
                if (httpCode == 401) pair()
            }
            refresh() // also fetches the outbox (a spoken "alarm laga do" is queued on the server). It used to be fetched twice here, one request more for every message.
          } finally { inflight-- }
        }
    }

    // ---- continuous conversation: mic (toggle) and Stop
    private fun renderConvo() {
        micB.background = roundBg(if (convo) c("#F59E0B") else c("#38BDF8"), oval = true)
        stopB.alpha = if (convo || listening || speaker.speaking || live?.active == true || core.state != CoreView.State.IDLE) 1f else .45f
        if (convo) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    // ---- voice mode (ON: KIRA speaks) and quick-start helpers
    private fun renderVoice() {
        voiceB.setImageResource(if (store.voiceOn) R.drawable.ic_speaker else R.drawable.ic_speaker_off)
        voiceB.background = roundBg(if (store.voiceOn) c("#7B6CFF") else c("#3A3F4D"), oval = true)
    }
    private fun toggleVoice() {
        store.voiceOn = !store.voiceOn; renderVoice()
        if (!store.voiceOn) { speaker.stop(); core.state = CoreView.State.IDLE; renderConvo(); resumeConvo() }
        toast(if (store.voiceOn) "Voice mode ON: KIRA bolkar jawab degi" else "Voice mode OFF: sirf likha hua jawab")
    }
    /** Wakes the Worker connection (TLS, cold start) while Boss is still speaking, so the answer starts sooner. */
    private fun warmUp() {
        val now = System.currentTimeMillis()
        if (now - lastWarm < 45_000 || store.token.isEmpty() || !Net.online(this)) return
        lastWarm = now
        bg { Api.call(this, "GET", "/state") }
    }

    /** Mic button: turns continuous conversation on (tap again, or the Stop button, turns it off). Long press changes the language. */
    private fun toggleConvo() {
        if (live?.active == true) { stopAll(); return }
        if (convo) { stopAll("Continuous mode band"); return }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { toast("Mic ki permission do"); return }
        convo = true; emptyStreak = 0; srvRetry = 0
        toast("Continuous mode ON: bolte raho. Rokne ke liye Stop dabao")
        renderConvo(); listen()
    }

    /** Stops everything at once: the mic, whatever KIRA is saying, a Live session, and any answer that is still on its way. */
    private fun stopAll(msg: String? = null) {
        convo = false; listening = false; reqGen++; listenGen++; srvRetry = 0
        try { recognizer?.cancel() } catch (_: Exception) { }
        speaker.stop()
        live?.let { if (it.active) it.stop() }
        MicService.resumeMic()
        clearLive()
        core.state = CoreView.State.IDLE
        renderConvo()
        if (msg != null) toast(msg)
    }

    /** Called when KIRA is done (spoke, or had nothing to say): open the mic again, if continuous mode is on. */
    private fun resumeConvo(delayMs: Long = 400) {
        if (!convo) return
        core.postDelayed({
            if (convo && !listening && inflight == 0 && !speaker.speaking && live?.active != true && !isFinishing && !isDestroyed) listen()
        }, delayMs)
    }

    /** Nothing was heard: try again, but give up after 3 empty rounds so the mic never stays open for nothing. */
    private fun onEmpty() {
        if (!convo) return
        if (++emptyStreak >= 3) stopAll("Kuch sunai nahi diya, continuous mode band") else resumeConvo(250)
    }

    /**
     * Error 11 = ERROR_SERVER_DISCONNECTED: Google's speech service was killed or restarted under us (battery saver, update, or an
     * on-device/offline recogniser that crashed). 10 = TOO_MANY_REQUESTS, 8 = BUSY, 5 = CLIENT are the same kind of passing fault.
     * None of them is Boss's fault, so KIRA quietly builds a fresh recogniser (listening online) and tries again, and only tells Boss after 3 failed tries.
     */
    private fun isTransientSpeechError(e: Int) = e == 11 || e == 10 || e == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || e == SpeechRecognizer.ERROR_CLIENT || e == SpeechRecognizer.ERROR_NETWORK_TIMEOUT || e == SpeechRecognizer.ERROR_NETWORK

    private fun retryListenSoon(error: Int): Boolean {
        if (srvRetry >= 3) return false
        srvRetry++
        if (error == 11 || error == 10) forceOnline = true // the offline/on-device recogniser is the usual one that drops: use the online one
        val gen = ++listenGen
        try { recognizer?.cancel() } catch (_: Exception) { }
        try { recognizer?.destroy() } catch (_: Exception) { }
        recognizer = null
        listening = true // keeps the Stop button and the orb in "listening" while we reconnect
        core.state = CoreView.State.LISTENING
        // Back off a little more each time: a service that was just killed needs a moment to come back.
        core.postDelayed({
            if (gen == listenGen && !isFinishing && !isDestroyed) { listening = false; listen() }
        }, 450L + srvRetry * 450L)
        return true
    }

    private fun speechGaveUp(error: Int) {
        listening = false; core.state = CoreView.State.IDLE; srvRetry = 0
        val msg = if (error == 11) "Google ki speech service jud nahi pa rahi. Phone mein Settings > Apps > Google (ya Speech Services) > Storage > Cache clear karo, ya Play Store se update karo. Tab tak likhkar bolo."
                  else "Sunne mein dikkat ($error)"
        if (convo) stopAll(msg) else { MicService.resumeMic(); renderConvo(); toast(msg) }
    }

    private fun listen() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { toast("Mic ki permission do"); convo = false; renderConvo(); return }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) { toast("Is phone par speech recognition nahi hai"); convo = false; renderConvo(); return }
        speaker.stop()
        warmUp()
        MicService.pauseMic(if (convo) 20 * 60_000L else 25_000L)
        val myGen = ++listenGen
        try { recognizer?.cancel() } catch (_: Exception) { }
        try { recognizer?.destroy() } catch (_: Exception) { }
        recognizer = null
        listening = true
        core.state = CoreView.State.LISTENING
        renderConvo()
        val rec = try { SpeechRecognizer.createSpeechRecognizer(this) } catch (e: Exception) { null }
        if (rec == null) { if (!retryListenSoon(11)) speechGaveUp(11); return }
        recognizer = rec
        rec.setRecognitionListener(object : RecognitionListener {
            override fun onResults(b: Bundle?) {
                if (myGen != listenGen) return
                listening = false; srvRetry = 0
                if (!convo) MicService.resumeMic()
                val t = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                input.setText("")
                if (t.isNullOrBlank()) { core.state = CoreView.State.IDLE; onEmpty() } else { emptyStreak = 0; ask(t) }
            }
            override fun onError(error: Int) {
                if (myGen != listenGen) return // a recogniser we already replaced or cancelled
                if ((error == 12 || error == 13) && store.fastVoice && !forceOnline && Net.online(this@MainActivity)) { // no offline pack: listen online instead of failing
                    listening = false; core.state = CoreView.State.IDLE
                    forceOnline = true; toast("Offline pack nahi mila, online sun rahi hoon. Tez ke liye Settings > Offline voice pack"); listen(); return
                }
                if (isTransientSpeechError(error)) {
                    // A real "nobody spoke" is NO_MATCH / SPEECH_TIMEOUT (handled below). These are service hiccups: reconnect silently.
                    if (retryListenSoon(error)) return
                    if (convo && (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || error == SpeechRecognizer.ERROR_CLIENT)) { listening = false; core.state = CoreView.State.IDLE; srvRetry = 0; if (++emptyStreak >= 3) stopAll("Sunne mein dikkat, continuous mode band") else resumeConvo(900); return }
                    speechGaveUp(error); return
                }
                listening = false; core.state = CoreView.State.IDLE
                if (!convo) {
                    MicService.resumeMic(); renderConvo()
                    if (error == 12 || error == 13) toast("Offline bolne ke liye phone mein Hindi/English offline speech pack chahiye: Settings > Google > Voice > Offline speech recognition")
                    else if (error != SpeechRecognizer.ERROR_NO_MATCH && error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT) toast("Sunne mein dikkat ($error)")
                    return
                }
                when (error) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> onEmpty()
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> stopAll("Mic ki permission do")
                    12, 13 -> stopAll("Offline bolne ke liye phone mein offline speech pack chahiye")
                    else -> stopAll("Sunne mein dikkat ($error), continuous mode band")
                }
            }
            override fun onReadyForSpeech(p: Bundle?) {}
            override fun onBeginningOfSpeech() { if (myGen == listenGen) srvRetry = 0 } // Boss is really being heard: the service works, the retry counter starts again
            override fun onRmsChanged(v: Float) { if (myGen == listenGen) core.level = v }
            override fun onBufferReceived(b: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(b: Bundle?) { if (myGen == listenGen) b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let { input.setText(it); input.setSelection(it.length) } }
            override fun onEvent(t: Int, p: Bundle?) {}
        })
        try {
            rec.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, packageName)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, (store.fastVoice && !forceOnline) || !Net.online(this)).putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 900L).putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 700L))
        } catch (e: Exception) { if (!retryListenSoon(11)) speechGaveUp(11) }
    }

    // ---- pairing
    private fun pair() {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val server = Hud.input(this, "Server URL", initial = store.server).apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI }
        val code = Hud.input(this, "Setup key ya 8 akshar ka code").apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS }
        box.addView(server, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) })
        box.addView(code, LinearLayout.LayoutParams(-1, -2))
        Hud(this).title("KIRA se judo").message("Pehla phone: server ka SETUP_KEY likho (wrangler secret put SETUP_KEY). Dusra phone: purane phone ki Settings > \"Naya device jodo\" ka code likho.").view(box)
            .positive("Jodo") {
                store.server = server.text.toString()
                bg {
                    val r = Api.call(this, "POST", "/pair", JSONObject().put("code", code.text.toString().trim()).put("name", Build.MODEL), auth = false)
                    val t = r.json?.optString("token").orEmpty()
                    ui { if (t.isNotEmpty()) { store.token = t; OfflineCache.clear(this); toast("Jud gaya"); append("KIRA: Jud gayi, Boss."); refresh() } else toast("Code galat ya expire ho gaya") }
                }
            }.negative("Baad mein").show()
    }

    // ---- panels (all need an unlocked phone; the server refuses when locked)
    private fun panel(title: String, path: String) {
        if (store.token.isEmpty()) { pair(); return }
        if (!Net.online(this)) { toast("$title ke liye internet chahiye"); return }
        bg {
            val sep = if (path.contains("?")) "&" else "?"
            val r = Api.call(this, "GET", "$path${sep}locked=${if (locked()) 1 else 0}")
            val j = r.json
            val text = when {
                j == null -> "Network nahi mila."
                j.has("error") -> j.optString("error")
                path == "/portfolio" -> j.optString("text")
                path == "/mail" -> j.optJSONArray("items")?.let { a -> (0 until a.length()).joinToString("\n\n") { a.getJSONObject(it).let { m -> m.optString("from") + "\n" + m.optString("subject") } } }.orEmpty().ifEmpty { "Koi unread mail nahi." }
                else -> j.optJSONArray("items")?.let { a -> (0 until a.length()).joinToString("\n\n") { a.getJSONObject(it).optString("text") } }.orEmpty().ifEmpty { "Abhi kuch nahi." }
            }
            ui { Hud(this).title(title).message(text).positive("Theek hai").show() }
        }
    }

    // ---- WhatsApp (reply goes through the approval flow, then the notification's own reply action)
    private fun listenerSettings() {
        try {
            if (Build.VERSION.SDK_INT >= 30) startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, ComponentName(this, WaListener::class.java).flattenToString()))
            else startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        } catch (_: Exception) {
            try { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) } catch (_: Exception) { toast("Settings nahi khul payi") }
        }
    }
    private fun appInfo() { try { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) } catch (_: Exception) { toast("Settings nahi khul payi") } }
    private fun batterySettings() { try { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (_: Exception) { toast("Settings nahi khul payi") } }

    private fun whatsApp() {
        WaStore.ensureBound(this)
        val list = WaStore.recent.toList()
        val help = if (!WaStore.enabled(this))
            "\n\nAgar Notification access ka switch grey ya band ho jaata hai (Android 13+): 'App info' kholo, upar teen dot wale menu mein 'Allow restricted settings' dabao, phir wapas switch ON karo."
        else ""
        val tail = if (list.isEmpty()) "\n\nAbhi koi allowed contact ka message nahi aaya.\nSettings > \"WhatsApp: allowed contact jodo\" mein naam likho (naam wahi jo WhatsApp mein dikhta hai), ya KIRA se bolo \"Rahul ko WhatsApp allow karo\"."
                   else "\n\nKisko reply karna hai? Tap karo."
        val h = Hud(this).title("WhatsApp").message(WaStore.status(this) + help + tail)
        if (list.isNotEmpty()) h.items(list.map { it.contact + ": " + it.say.take(80) }) { i -> replyDialog(list[i]) }
        h.positive("Theek hai").neutral("Notification access") { listenerSettings() }.neutral("App info") { appInfo() }.neutral("Battery") { batterySettings() }.show()
    }

    private fun replyDialog(m: WaStore.Msg) {
        val et = Hud.input(this, "Reply likho (approval ke baad jaayega)", multiline = true)
        Hud(this).title("Reply: ${m.contact}").view(et).positive("Approval maango") {
            bg {
                val r = Api.call(this, "POST", "/wa/draft", JSONObject().put("contact", m.contact).put("text", et.text.toString()).put("key", m.key).put("locked", locked()))
                ui { append("KIRA: " + r.say.ifEmpty { "Network nahi mila." }) }
                refresh()
            }
        }.negative("Raho").show()
    }

    // ---- Live voice and photo/PDF questions
    private fun toggleLive() {
        val l = live
        if (l != null && l.active) { stopAll("Live band"); return }
        if (store.token.isEmpty()) { pair(); return }
        if (!Net.online(this)) { toast("Live voice ke liye internet chahiye. Bina net ke mic button se bolo: alarm, timer, call, kharcha sab chalega."); return }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { toast("Mic ki permission do"); return }
        convo = false; listening = false; listenGen++; try { recognizer?.cancel() } catch (_: Exception) { }
        speaker.stop()
        MicService.pauseMic(6 * 3_600_000L)
        live = LiveClient(this, object : LiveClient.Listener {
            override fun onState(text: String) { ui { status.text = text; renderConvo(); if (text == "Live band") { MicService.resumeMic(); core.state = CoreView.State.IDLE } else if (text.startsWith("Live: bolo")) core.state = CoreView.State.LISTENING } }
            override fun onSpeaking(on: Boolean) { ui { core.state = if (on) CoreView.State.SPEAKING else CoreView.State.LISTENING } }
            override fun onTurn(boss: String, kira: String) { ui { if (boss.isNotEmpty()) append("Boss: $boss"); if (kira.isNotEmpty()) append("KIRA: $kira") } }
            override fun onApproval() { refresh() }
        }) { locked() }.also { it.start() }
        toast("Live voice: headphones laga lo to beech mein tok sakte ho")
    }

    private fun pickMedia() {
        startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "application/pdf")), 77)
    }

    /** Takes a photo with the phone's own camera app (no camera permission needed) and asks KIRA about it. */
    private fun takePhoto() {
        if (store.token.isEmpty()) { pair(); return }
        if (Build.VERSION.SDK_INT < 29) { toast("Camera photo Android 10 ya upar par chalta hai. Photo/PDF button se gallery wali photo use karo."); return }
        val cv = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, "kira_${System.currentTimeMillis()}.jpg")
            put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
            put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/KIRA")
        }
        val uri = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv)
        if (uri == null) { toast("Camera nahi khul paya"); return }
        cameraUri = uri
        try { startActivityForResult(Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri), CAMERA_REQ) }
        catch (_: Exception) { cameraUri = null; try { contentResolver.delete(uri, null, null) } catch (_: Exception) { }; toast("Camera app nahi mila") }
    }

    // ---- YouTube upload (video or Short, with title, caption and tags)
    /** Chip tapped. If an approved upload is waiting for its video, pick that video; otherwise start a new upload. */
    private fun ytFlow() {
        if (store.token.isEmpty()) { pair(); return }
        if (YtUpload.hasPending(this)) { ytContinue(); return }
        pickVideo(YtUpload.REQ_PICK_NEW)
    }

    /** An approved upload is waiting: use the video already chosen, or ask for it. */
    private fun ytContinue() {
        val session = store.get("yt_session")
        if (session.isEmpty()) { ytFlow(); return }
        val saved = store.get("yt_uri")
        if (saved.isNotEmpty() && YtUpload.start(this, Uri.parse(saved), session, store.get("yt_title"))) { toast("Upload shuru, progress notification mein dikhega"); return }
        toast("Approve ho chuki upload ke liye video chuno")
        pickVideo(YtUpload.REQ_PICK_FOR_SESSION)
    }

    private fun pickVideo(req: Int) {
        startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("video/*")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION), req)
    }

    private fun keepAccess(uri: Uri) { try { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Exception) { } }

    private fun ytDialog(uri: Uri) {
        val info = YtUpload.describe(this, uri)
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val title = Hud.input(this, "Title (max 100 akshar)", initial = info.name.substringBeforeLast('.').replace('_', ' ').replace('-', ' ').take(100))
        val caption = Hud.input(this, "Caption / description (hashtags bhi yahin likho)", multiline = true)
        val tags = Hud.input(this, "Tags, comma se alag: vlog, delhi, food")
        val short = CheckBox(this).apply { text = "Ye YouTube Short hai (vertical, 3 min tak)"; isChecked = info.short; setTextColor(Theme.text); textSize = 13f }
        val names = listOf("Private", "Unlisted", "Public")
        val priv = RadioGroup(this).apply { orientation = RadioGroup.HORIZONTAL }
        names.forEachIndexed { i, n -> priv.addView(RadioButton(this).apply { text = n; id = 1000 + i; setTextColor(Theme.text); textSize = 13f }) }
        priv.check(1000)
        val gap = { LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) } }
        box.addView(title, gap()); box.addView(caption, gap()); box.addView(tags, gap()); box.addView(short, gap()); box.addView(priv, gap())
        val mb = if (info.size > 0) " (${info.size / 1_048_576} MB)" else ""
        Hud(this).title("YouTube upload").message("${info.name}$mb\nApproval ke baad hi upload shuru hoga. Pehle Private rakhna theek rehta hai.").view(box)
            .positive("Approval maango") {
                val ref = java.util.UUID.randomUUID().toString().replace("-", "").take(10)
                YtUpload.remember(this, ref, uri)
                val privacy = listOf("private", "unlisted", "public")[(priv.checkedRadioButtonId - 1000).coerceIn(0, 2)]
                val body = JSONObject().put("title", title.text.toString().trim().ifEmpty { "Video" }).put("description", caption.text.toString().trim())
                    .put("tags", tags.text.toString().trim()).put("kind", if (short.isChecked) "short" else "video").put("privacy", privacy)
                    .put("size", info.size).put("mime", info.mime).put("ref", ref)
                bg {
                    body.put("locked", locked())
                    val r = Api.call(this, "POST", "/yt/draft", body)
                    ui { append("KIRA: " + r.say.ifEmpty { "Network nahi mila." }) }
                    refresh()
                }
            }.negative("Raho").show()
    }

    @Deprecated("simple picker result")
    override fun onActivityResult(req: Int, res: Int, data: Intent?) {
        super.onActivityResult(req, res, data)
        val uri = data?.data
        when (req) {
            77 -> if (res == RESULT_OK && uri != null) startActivity(Intent(this, ShareActivity::class.java).setAction(Intent.ACTION_SEND)
                .setType(contentResolver.getType(uri) ?: "image/*").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            CAMERA_REQ -> {
                val photo = cameraUri; cameraUri = null
                if (photo != null) {
                    if (res == RESULT_OK) startActivity(Intent(this, ShareActivity::class.java).setAction(Intent.ACTION_SEND)
                        .setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, photo).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
                    else try { contentResolver.delete(photo, null, null) } catch (_: Exception) { } // cancelled: remove the empty gallery entry
                }
            }
            YtUpload.REQ_PICK_FOR_SESSION -> if (res == RESULT_OK && uri != null) {
                keepAccess(uri)
                val session = store.get("yt_session")
                if (session.isNotEmpty() && YtUpload.start(this, uri, session, store.get("yt_title"))) toast("Upload shuru, progress notification mein dikhega")
                else toast("Upload shuru nahi ho paya, dobara try karo")
            }
            YtUpload.REQ_PICK_NEW -> if (res == RESULT_OK && uri != null) { keepAccess(uri); ytDialog(uri) }
            REQ_BACKUP_SAVE -> { val text = pendingBackup; pendingBackup = null
                if (res == RESULT_OK && uri != null && text != null) bg {
                    val ok = try { contentResolver.openOutputStream(uri)?.use { it.write(text.toByteArray()) } != null } catch (e: Exception) { false }
                    ui { toast(if (ok) "Backup file save ho gayi. Use Drive ya WhatsApp par sambhal ke rakho." else "Backup save nahi hua") }
                }
            }
            REQ_BACKUP_LOAD -> if (res == RESULT_OK && uri != null) bg {
                val text = try { contentResolver.openInputStream(uri)?.use { it.readBytes().take(AppBackup.MAX_BYTES + 1).toByteArray().toString(Charsets.UTF_8) } } catch (e: Exception) { null }
                val msg = if (text == null) "File padh nahi payi" else AppBackup.restore(this, text)
                ui { append("KIRA: $msg"); if (MicService.running()) startForegroundService(Intent(this, MicService::class.java)); refresh() }
            }
        }
    }

    // ---- Phase 9: meeting mode
    private fun toggleMeeting() {
        val m = meeting
        if (m == null) {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { toast("Mic ki permission do"); return }
            Hud(this).title("Meeting mode").message("Pehle sabko bata do ki aap notes ke liye record kar rahe ho. Awaaz save ya upload nahi hoti; sirf likha hua text server par jaakar summary banta hai, aur wo text bhi save nahi hota.")
                .positive("Shuru karo") {
                    MicService.pauseMic(6 * 3_600_000L)
                    meeting = MeetingRecorder(this) { n -> status.text = "● REC MEETING  ($n akshar)" }.also { it.start() }
                    status.setTextColor(Color.parseColor("#F87171")); status.text = "● REC MEETING"
                    Notifs.ongoing(this, "Meeting record ho rahi hai")
                }.negative("Raho").show()
        } else {
            val transcript = m.stop(); meeting = null; MicService.resumeMic()
            status.setTextColor(Color.parseColor("#CFC8FF")); Notifs.clearOngoing(this); refresh()
            if (transcript.length < 40) { toast("Kuch khaas sunai nahi diya"); return }
            val title = Hud.input(this, "Meeting ka naam")
            Hud(this).title("Summary banau?").view(title).positive("Banao") {
                if (!Net.online(this)) {
                    toast(if (PendingMeetings.add(this, title.text.toString(), transcript)) "Net nahi hai: likha hua text rakh liya, net aate hi summary banegi" else "Pehle se 3 meeting ruki hain")
                    return@positive
                }
                core.state = CoreView.State.THINKING
                bg {
                    val r = Api.call(this, "POST", "/meeting", JSONObject().put("title", title.text.toString()).put("transcript", transcript))
                    val s = r.json?.optString("summary").orEmpty()
                    val acts = r.json?.optJSONArray("actions")
                    val text = if (!r.ok) "Summary nahi ban payi (${r.code})." else s + (acts?.let { a -> if (a.length() > 0) "\n\nKaam:\n" + (0 until a.length()).joinToString("\n") { "- " + a.getString(it) } else "" } ?: "")
                    ui { core.state = CoreView.State.IDLE; Hud(this).title("Meeting summary").message(text).positive("Theek hai").show() }
                }
            }.negative("Chhodo").show()
        }
    }

    // ---- backup (wake word voice + settings) to a file Boss picks, and restore from it
    private fun backupDialog() {
        val wake = if (AppBackup.hasWake(this)) "sikhaya hua hai" else "abhi sikhaya nahi"
        Hud(this).title("Backup / Restore").message("Backup file mein: wake word ki awaaz (sirf numbers, recording nahi), sensitivity, AI (Friday/Jarvis/Edith), awaaz aur server ka address. Pairing token ya koi secret isme nahi jaata.\n\nWake word abhi: $wake.\n\nNaya phone ya reinstall ho to 'Wapas lao' dabao: 2 minute dobara record nahi karna padega. Notes, tasks aur yaadon ka backup Dashboard > Backup mein hai.")
            .positive("Backup lo") { startBackup() }.neutral("Wapas lao") { startRestore() }.negative("Raho").show()
    }

    private fun startBackup() {
        pendingBackup = try { AppBackup.build(this) } catch (e: Exception) { null }
        if (pendingBackup == null) { toast("Backup nahi ban paya"); return }
        val day = java.text.SimpleDateFormat("yyyyMMdd", java.util.Locale.US).format(java.util.Date())
        try { startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, "kira-app-backup-$day.json"), REQ_BACKUP_SAVE) }
        catch (_: Exception) { pendingBackup = null; toast("Save nahi ho paya") }
    }

    private fun startRestore() {
        try { startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), REQ_BACKUP_LOAD) } catch (_: Exception) { toast("File nahi khul payi") }
    }

    /** v5.8.2: KIRA's own offline voice: status, download of a voice pack (.zip link) and a test. */
    private fun ownVoiceDialog() {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val url = Hud.input(this, "Voice pack .zip ka https link", initial = store.packUrl).apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI }
        box.addView(url, LinearLayout.LayoutParams(-1, -2))
        Hud(this).title("KIRA ki apni awaaz (offline)").message(OwnVoice.status(this) + "\n\nPack banane aur engine jodne ke tareeke: docs/OWN_VOICE.md").view(box)
            .positive("Download") {
                val u = url.text.toString().trim()
                if (u.isEmpty()) { toast("Pehle pack ka .zip link likho"); return@positive }
                store.packUrl = u
                bg {
                    val err = OwnVoice.download(this, u) { p -> ui { status.text = p } }
                    ui {
                        if (err == null) { store.ownVoice = true; toast(if (SherpaBridge.available) "Apni awaaz tayyar" else "Pack aa gaya, par engine app mein nahi hai"); if (OwnVoice.ready(this)) speaker.say("नमस्ते बॉस, मैं किरा हूँ।", true) }
                        else toast(err)
                    }
                }
            }
            .neutral("Chalu + test") {
                store.ownVoice = true
                if (OwnVoice.ready(this)) speaker.say("नमस्ते बॉस, मैं किरा हूँ। यही मेरी अपनी आवाज़ है।", true) else toast(OwnVoice.status(this).lines().take(2).joinToString(" | "))
            }
            .negative("Raho").show()
    }

    private fun offlinePackDialog() {
        Hud(this).title("Offline voice pack").message("Tez jawab ke liye phone mein 2 cheezen chahiye:\n\n1) Offline speech recognition: Settings > Google > Voice (ya Voice input) > Offline speech recognition > English (India) download karo.\n2) Phone ki text-to-speech awaaz: English (India) data install karo.\n\nDono ke baad bolna aur jawab dono bina net ke round trip ke turant hote hain.")
            .positive("Voice settings") { try { startActivity(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS)) } catch (_: Exception) { toast("Settings nahi khul payi") } }
            .neutral("Awaaz data install") { try { startActivity(Intent(android.speech.tts.TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA)) } catch (_: Exception) { toast("TTS settings nahi khul payi") } }
            .negative("Raho").show()
    }

    // ---- settings
    private fun personaLabel(p: String) = when (p) { "friday" -> "Friday"; "jarvis" -> "Jarvis"; "edith" -> "Edith"; else -> "Normal" }
    /** Normal -> Friday -> Jarvis -> Edith -> Normal. The server changes tone and default specialist only; tools and safety rules stay the same. */
    private fun cyclePersona() {
        val all = Store.PERSONAS
        store.persona = all[(all.indexOf(store.persona) + 1) % all.size]
        toast("AI: " + personaLabel(store.persona) + if (store.persona == "jarvis") " (ab mard awaaz ke andaaz mein Hindi)" else "")
    }
    /** v5.1: the full web dashboard (every tab and control) inside the app, logged in with this phone. */
    private fun openDash(tab: String = "home") {
        if (store.token.isEmpty()) { toast("Pehle KIRA se jodo"); pair(); return }
        startActivity(Intent(this, DashActivity::class.java).putExtra("tab", tab))
    }
    private fun settings() {
        val items = listOf<Pair<String, () -> Unit>>(
            "Poora Dashboard kholo (har control)" to { openDash() },
            "Backup / Restore: wake word awaaz + settings" to { backupDialog() },
            (if (store.voiceOn) "Voice mode: ON (KIRA bolkar jawab deti hai). Band karo" else "Voice mode: OFF (sirf text). Chalu karo") to { toggleVoice() },
            (if (store.fastVoice) "Tez awaaz: ON (offline sunna + phone ki awaaz). Band karo" else "Tez awaaz: OFF (online). Chalu karo") to { store.fastVoice = !store.fastVoice; forceOnline = false; toast(if (store.fastVoice) "Tez awaaz ON" else "Tez awaaz OFF") },
            (if (store.voiceLock) "Ek hi awaaz (Voice lock): ON. Band karo" else "Ek hi awaaz (Voice lock): OFF. Chalu karo (server ki awaaz hi, phone ki alag awaaz kabhi nahi)") to { store.voiceLock = !store.voiceLock; toast(if (store.voiceLock) "Voice lock ON: hamesha ek hi awaaz" else "Voice lock OFF") },
            (if (store.ownVoice) "KIRA ki apni awaaz (offline): ON. Band karo" else "KIRA ki apni awaaz (offline): OFF. Chalu karo") to { store.ownVoice = !store.ownVoice; toast(if (!store.ownVoice) "Apni awaaz band" else if (OwnVoice.ready(this)) "Apni awaaz ON: hamesha wahi awaaz, bina net" else "ON, par pack/engine nahi hai: neeche 'Apni awaaz: pack download' dekho") },
            "Apni awaaz: pack download / status" to { ownVoiceDialog() },
            "Apni awaaz ka pack hatao" to { OwnVoice.delete(this); toast("Pack hata diya") },
            "Hindi awaaz download karo (offline, phone ki voice data)" to { try { startActivity(Intent(android.speech.tts.TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA)) } catch (e: Exception) { toast("Phone Settings > Text-to-speech > Google > Hindi voice data se download karo") } },
            "Digital assistant banao: Settings kholo (KIRA ko default assistant chuno)" to { try { startActivity(Intent(android.provider.Settings.ACTION_VOICE_INPUT_SETTINGS)) } catch (e: Exception) { try { startActivity(Intent(android.provider.Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) } catch (e2: Exception) { toast("Settings > Apps > Default apps > Digital assistant app") } } },
            "Offline voice pack (tez awaaz ke liye): install / check" to { offlinePackDialog() },
            "Phone jodo / dobara jodo" to { pair() },
            "AI chuno: ${personaLabel(store.persona)} (Friday / Jarvis / Edith)" to { cyclePersona() },
            "Awaaz badlo (phone ki Hindi voice, backup)" to { toast("Awaaz: " + speaker.cycleVoice()); speaker.say("नमस्ते बॉस, मैं किरा हूँ।", true) },
            (if (store.sleep) "Sleep mode band karo" else "Sleep mode chalu karo (WhatsApp bolna band)") to { store.sleep = !store.sleep; toast(if (store.sleep) "Sleep mode chalu" else "Sleep mode band") },
            "WhatsApp: jaanch aur setup" to { whatsApp() },
            "Google jodo (mail bhejna ke saath)" to { googleConnect() },
            "Autopilot: bina Approve ke bhejna (dekho / badlo)" to { autopilotDialog() },
            "Naya device jodo (code dikhao)" to { newDeviceCode() },
            "WhatsApp: allowed contact jodo" to { waAllowDialog() },
            "WhatsApp seedha bhejna (Accessibility ON karo)" to { try { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) } catch (_: Exception) { toast("Settings nahi khul payi") } },
            "SMS aur Call seedha karne ki permission" to { requestPermissions(arrayOf(Manifest.permission.SEND_SMS, Manifest.permission.CALL_PHONE, Manifest.permission.READ_CONTACTS), 4) },
            "KIRA STOP / START" to { Hud(this).message("KIRA ko rokna hai ya chalu karna hai?").danger("STOP") { setStop(true) }.positive("START") { setStop(false) }.show() },
            "Wake word sikhao (apni awaaz se: Hey Kira, Hello Kira, Kira, Suno Kira)" to { trainWake() },
            "Wake word chalu karo" to { wakeOn() },
            "Wake word band karo" to { stopService(Intent(this, MicService::class.java)); toast("Wake word band") },
            "Wake word sensitivity (galat jaagna / na jaagna)" to { wakeSensDialog() },
            "App apne-aap khule (Display over other apps)" to { overlaySettings() },
            "Meri location abhi KIRA ko bhejo" to { sendLocationNow() },
            "Offline: naam se call / SMS (Contacts permission)" to { if (ContactLookup.granted(this)) toast("Contacts ki permission pehle se hai") else requestPermissions(arrayOf(Manifest.permission.READ_CONTACTS), 3) },
            "Offline: ruki hui entries abhi sync karo (${OfflineQueue.count(this)} baaki)" to { if (!Net.online(this)) toast("Net nahi hai") else OfflineQueue.sync(this) { msg -> ui { append("KIRA: $msg") } } },
            "Wake word: Picovoice AccessKey (purana raasta)" to { accessKeyDialog() },
        )
        Hud(this).title("Settings").items(items.map { it.first }) { i -> items[i].second() }.show()
    }

    // ---- wake word (on-device, trained on Boss's own voice)
    private fun wakeOn() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { toast("Mic ki permission do"); return }
        if (!WakeFiles.trained(this) && store.wakeKey.isEmpty()) { toast("Pehle 'Wake word sikhao' mein apni awaaz record karo"); trainWake(); return }
        store.sleep = false
        startForegroundService(Intent(this, MicService::class.java))
        toast(if (Settings.canDrawOverlays(this)) "Wake word chalu: bolo 'Hey Kira'" else "Wake word chalu. Bolne par app khud kholne ke liye 'Display over other apps' ki permission bhi do.")
    }

    private fun trainWake() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { toast("Mic ki permission do"); requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1); return }
        stopAll()
        stopService(Intent(this, MicService::class.java)) // the training needs the microphone to itself (WakeTrainer waits until it is really free)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) // v5.8: a locked screen takes the mic away mid-training
        val tv = TextView(this).apply { text = "Shaant jagah par, phone ko munh se ek haath door rakho, normal awaaz mein bolo. Har beep ke BAAD bolna hai (~1 minute).\n\nShuru ho raha hai..."; setTextColor(Theme.text); textSize = 15f; setLineSpacing(0f, 1.2f) }
        val meter = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100; progress = 0
            progressTintList = android.content.res.ColorStateList.valueOf(c("#38BDF8")); progressBackgroundTintList = android.content.res.ColorStateList.valueOf(Theme.border)
        }
        val meterLabel = TextView(this).apply { text = "Mic level"; setTextColor(c("#6F7889")); textSize = 11f; setPadding(0, dp(12), 0, dp(2)) }
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; addView(tv); addView(meterLabel); addView(meter, LinearLayout.LayoutParams(-1, dp(8))) }
        // v5.8: sticky = Back / a tap outside / another popup can no longer close it (that silently cancelled the training before). Only "Roko" stops it.
        Hud(this).title("Wake word sikhao").view(box).sticky().negative("Roko") { WakeTrainer.cancel = true }.show()
        WakeTrainer.run(this, { text, step, total -> ui { tv.text = "$text\n\n($step/$total)" } }, { result ->
            ui {
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                Hud.dismissCurrent()
                if (result == null) toast("Training roki gayi")
                else if (result.startsWith("OK")) {
                    if (store.wakeSens == 1.0f) store.wakeSens = 1.25f // v5.8: start on "Easy"; Settings > sensitivity can make it stricter
                    Hud(this).title("Wake word taiyaar").message("Ab 'Hey Kira', 'Kira' ya 'Suno Kira' bolo. Agar bahut galat jaagti hai ya jaagti nahi, Settings mein sensitivity badlo.").positive("Chalu karo") { wakeOn() }.neutral("Backup lo") { startBackup() }.negative("Baad mein").show()
                } else Hud(this).title("Wake word").message(result).positive("Dobara try") { trainWake() }.negative("Theek hai").show()
            }
        }, { lvl -> ui { meter.progress = lvl } })
    }

    private fun wakeSensDialog() {
        val opts = listOf("Strict (kam galat jaagna)" to 0.8f, "Normal" to 1.0f, "Easy (aasani se jaage)" to 1.25f, "Bahut easy" to 1.5f)
        Hud(this).title("Wake word sensitivity").message("Abhi: " + opts.minByOrNull { Math.abs(it.second - store.wakeSens) }!!.first).items(opts.map { it.first }) { i ->
            store.wakeSens = opts[i].second; toast("Save ho gaya"); if (MicService.running()) startForegroundService(Intent(this, MicService::class.java))
        }.show()
    }

    private fun overlaySettings() {
        if (Settings.canDrawOverlays(this)) { toast("Ye permission pehle se di hui hai"); return }
        try { startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))) } catch (_: Exception) { appInfo() }
    }

    private fun sendLocationNow() {
        if (!Where.granted(this)) { requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 2); return }
        Where.refresh(this) { l -> ui { toast(if (l != null) "Location bhej di" else "Location nahi mili. Phone ki Location (GPS) ON karo.") } }
    }

    private fun accessKeyDialog() {
        val et = Hud.input(this, "Picovoice AccessKey", initial = store.wakeKey)
        Hud(this).title("Wake word").message("Ye key sirf is phone mein save hoti hai (git ya server mein nahi).").view(et)
            .positive("Save") { store.wakeKey = et.text.toString(); toast("Save ho gayi") }.negative("Raho").show()
    }

    // ---- v5.0: everything that used to need Telegram or the web dashboard
    private fun googleConnect() {
        if (store.token.isEmpty()) { pair(); return }
        bg {
            val r = Api.call(this, "POST", "/google/connect", JSONObject().put("write", true).put("locked", locked()))
            val url = r.json?.optString("url").orEmpty()
            ui {
                if (url.isEmpty()) { toast(r.say.ifEmpty { "Nahi hua" }); return@ui }
                toast("Browser mein Google login khulega: Allow dabao")
                try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) { Hud(this).title("Google jodo").message(url).positive("Theek hai").show() }
            }
        }
    }

    private fun autopilotDialog() {
        if (store.token.isEmpty()) { pair(); return }
        bg {
            val r = Api.call(this, "GET", "/settings")
            val on = r.json?.optBoolean("autopilot") ?: false
            val help = r.json?.optString("autopilot_help").orEmpty()
            ui {
                if (!r.ok) { toast("Nahi hua"); return@ui }
                val h = Hud(this).title("Autopilot: " + (if (on) "ON" else "OFF"))
                    .message((if (on) "Abhi mail / SMS / WhatsApp / call bina Approve ke chalte hain.\n\n" else "Abhi har bhejne wale kaam par Approve card aata hai (chat mein, content ke saath).\n\n") + help)
                if (on) h.danger("OFF karo") { setAutopilot(false) } else h.positive("ON karo") { setAutopilot(true) }
                h.negative("Raho").show()
            }
        }
    }
    private fun setAutopilot(on: Boolean) { bg { val r = Api.call(this, "POST", "/settings", JSONObject().put("autopilot", on).put("locked", locked())); ui { toast(if (r.ok) "Autopilot " + (if (on) "ON" else "OFF") else "Nahi hua") } } }

    private fun newDeviceCode() {
        if (store.token.isEmpty()) { pair(); return }
        bg {
            val r = Api.call(this, "POST", "/pair/new", JSONObject())
            val code = r.json?.optString("code").orEmpty()
            ui { if (code.isEmpty()) toast("Nahi hua") else Hud(this).title("Naya device").message("Naye phone / browser mein ye code 10 minute ke andar likho:\n\n$code\n\nServer: ${r.json?.optString("server").orEmpty()}").positive("Theek hai").show() }
        }
    }

    private fun waAllowDialog() {
        if (store.token.isEmpty()) { pair(); return }
        val et = Hud.input(this, "Contact ka naam (jaise WhatsApp mein dikhta hai)")
        Hud(this).title("WhatsApp allowed contact").message("Sirf in logon ke messages KIRA padhegi aur inko reply bhej sakti hai.").view(et)
            .positive("Jodo") { bg { val r = Api.call(this, "POST", "/wa/allow", JSONObject().put("name", et.text.toString()).put("on", true).put("locked", locked())); ui { toast(if (r.ok) "Jod diya" else r.say.ifEmpty { "Nahi hua" }) } } }
            .neutral("Hatao") { bg { val r = Api.call(this, "POST", "/wa/allow", JSONObject().put("name", et.text.toString()).put("on", false).put("locked", locked())); ui { toast(if (r.ok) "Hata diya" else r.say.ifEmpty { "Nahi hua" }) } } }
            .negative("Raho").show()
    }

    private fun setStop(on: Boolean) { bg { val r = Api.call(this, "POST", "/stop", JSONObject().put("on", on)); ui { toast(if (r.ok) (if (on) "STOP" else "START") else "Nahi hua") } } }
}
