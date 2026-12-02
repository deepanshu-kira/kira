package com.kira.app

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.KeyguardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject

/** KIRA HUD: glowing core, chat, approvals, and panels. Built in code on purpose (no libraries, nothing to configure). */
class MainActivity : Activity() {
    companion object { @Volatile var visible = false }

    private lateinit var store: Store
    private lateinit var core: CoreView
    private lateinit var log: LinearLayout
    private lateinit var logScroll: ScrollView
    private lateinit var approvals: LinearLayout
    private lateinit var status: TextView
    private lateinit var input: EditText
    private lateinit var speaker: Speaker
    private var recognizer: SpeechRecognizer? = null
    private var meeting: MeetingRecorder? = null
    private var lang = "hi-IN"
    private var live: LiveClient? = null

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun locked() = (getSystemService(KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked
    private fun ui(block: () -> Unit) = runOnUiThread { block() }

    private fun c(hex: String) = Color.parseColor(hex)

    private fun roundBg(fill: Int, radius: Int = 18, stroke: Int = 0, oval: Boolean = false) = GradientDrawable().apply {
        if (oval) setShape(GradientDrawable.OVAL) else setCornerRadius(dp(radius).toFloat())
        setColor(fill)
        if (stroke != 0) setStroke(dp(1), stroke)
    }

    /** kind 0 = filled violet, kind 1 = red outline (reject). */
    private fun btn(label: String, kind: Int = 0, onClick: () -> Unit) = Button(this).apply {
        text = label; isAllCaps = false; textSize = 13f; stateListAnimator = null
        minHeight = 0; minimumHeight = 0; minWidth = 0; minimumWidth = 0
        if (kind == 1) { setTextColor(c("#F87171")); background = roundBg(Color.TRANSPARENT, 12, c("#F87171")) }
        else { setTextColor(Color.WHITE); background = roundBg(c("#6D4ADF"), 12) }
        setPadding(dp(18), dp(8), dp(18), dp(8)); setOnClickListener { onClick() }
    }

    private fun chip(label: String, onClick: () -> Unit) = TextView(this).apply {
        text = label; textSize = 13f; setTextColor(c("#D9CCFF")); gravity = Gravity.CENTER
        background = roundBg(c("#1A1236"), 20, c("#3A2C70"))
        setPadding(dp(14), dp(8), dp(14), dp(8)); isClickable = true; setOnClickListener { onClick() }
    }

    private fun roundBtn(label: String, fill: Int, onClick: () -> Unit) = TextView(this).apply {
        text = label; textSize = 18f; gravity = Gravity.CENTER; setTextColor(Color.WHITE)
        background = roundBg(fill, oval = true); isClickable = true; setOnClickListener { onClick() }
    }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        store = Store(this)
        speaker = Speaker.get(this)
        speaker.onDone = { ui { core.state = CoreView.State.IDLE } }
        Notifs.channels(this)

        window.statusBarColor = c("#05030A"); window.navigationBarColor = c("#05030A")
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(c("#05030A")); setPadding(dp(14), dp(28), dp(14), dp(12)) }
        root.setOnApplyWindowInsetsListener { v, ins -> v.setPadding(dp(14), ins.systemWindowInsetTop + dp(8), dp(14), ins.systemWindowInsetBottom + dp(10)); ins }

        val title = TextView(this).apply { text = "K I R A"; setTextColor(c("#22D3EE")); textSize = 18f; typeface = Typeface.DEFAULT_BOLD; letterSpacing = 0.25f }
        status = TextView(this).apply {
            setTextColor(c("#8F80C4")); textSize = 11f; gravity = Gravity.CENTER
            background = roundBg(c("#14102B"), 20, c("#2A1F4D")); setPadding(dp(12), dp(5), dp(12), dp(5))
        }
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        head.addView(title, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)); head.addView(status)

        core = CoreView(this)
        log = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(2), dp(6), dp(2), dp(6)) }
        logScroll = ScrollView(this).apply { addView(log); isVerticalScrollBarEnabled = false }
        approvals = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }

        val panels = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        for ((name, fn) in listOf<Pair<String, () -> Unit>>(
            "\u2709 Mail" to { panel("Mail", "/mail") }, "\uD83D\uDCC8 Portfolio" to { panel("Portfolio", "/portfolio") }, "\uD83D\uDCF0 Feed" to { panel("Feed", "/feed") },
            "\uD83C\uDF99 Live" to { toggleLive() }, "\uD83D\uDDBC Photo/PDF" to { pickMedia() },
            "\uD83D\uDCAC WhatsApp" to { whatsApp() }, "\uD83D\uDCDD Meeting" to { toggleMeeting() }, "\u2699 Settings" to { settings() },
        )) panels.addView(chip(name, fn), LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { rightMargin = dp(8) })
        val panelScroll = HorizontalScrollView(this).apply { addView(panels); isHorizontalScrollBarEnabled = false }

        input = EditText(this).apply {
            hint = "KIRA se baat karo..."; setHintTextColor(c("#6F62A0")); setTextColor(Color.WHITE); textSize = 15f
            background = null; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES; maxLines = 3
        }
        val sendB = roundBtn("\u27A4", c("#6D4ADF")) { val t = input.text.toString().trim(); if (t.isNotEmpty()) { input.setText(""); ask(t) } }
        val micB = roundBtn("\uD83C\uDFA4", c("#0E7490")) { listen() }.apply { setOnLongClickListener { lang = if (lang == "hi-IN") "en-IN" else "hi-IN"; toast("Bhasha: $lang"); true } }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            background = roundBg(c("#120C22"), 28, c("#33266B")); setPadding(dp(16), dp(4), dp(6), dp(4))
        }
        bar.addView(input, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(micB, LinearLayout.LayoutParams(dp(42), dp(42)).apply { rightMargin = dp(6) })
        bar.addView(sendB, LinearLayout.LayoutParams(dp(42), dp(42)))

        root.addView(head)
        root.addView(core, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 0.8f))
        root.addView(approvals)
        root.addView(logScroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1.4f))
        root.addView(panelScroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8); bottomMargin = dp(8) })
        root.addView(bar)
        setContentView(root)

        requestPermissions(buildList { add(Manifest.permission.RECORD_AUDIO); if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS) }.toTypedArray(), 1)
        if (store.token.isEmpty()) pair() else append("KIRA: Namaste Boss. Bolo ya likho.")
    }

    override fun onResume() {
        super.onResume(); visible = true
        refresh()
        if (intent?.getBooleanExtra("listen", false) == true) { intent.removeExtra("listen"); listen() }
    }
    override fun onPause() { visible = false; live?.stop(); super.onPause() } // Live mic is only on while the app is on screen
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); intent = i }
    override fun onDestroy() { recognizer?.destroy(); meeting?.stop(); Notifs.clearOngoing(this); super.onDestroy() }

    private fun toast(t: String) = Toast.makeText(this, t, Toast.LENGTH_SHORT).show()
    private fun append(t: String) {
        val mine = t.startsWith("Boss:")
        val body = t.removePrefix("Boss:").removePrefix("KIRA:").trim()
        val bubble = TextView(this).apply {
            text = body; textSize = 15f; setTextColor(Color.WHITE)
            maxWidth = (resources.displayMetrics.widthPixels * 0.8f).toInt()
            background = if (mine) roundBg(c("#6D4ADF"), 18) else roundBg(c("#17112E"), 18, c("#2F2360"))
            setPadding(dp(14), dp(10), dp(14), dp(10))
        }
        log.addView(bubble, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            gravity = if (mine) Gravity.END else Gravity.START; bottomMargin = dp(8)
        })
        logScroll.post { logScroll.fullScroll(View.FOCUS_DOWN) }
    }

    private fun refresh() {
        status.text = if (store.token.isEmpty()) "Pair nahi hua" else store.server.removePrefix("https://") + if (locked()) "  |  LOCKED" else ""
        if (store.token.isEmpty()) return
        Push.register(this)
        OutboxSync.run(this)
        bg {
            val r = Api.call(this, "GET", "/approvals")
            val arr = r.json?.optJSONArray("pending")
            ui {
                approvals.removeAllViews()
                if (arr != null) for (i in 0 until arr.length()) addApproval(arr.getJSONObject(i))
            }
        }
    }

    private fun addApproval(p: JSONObject) {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; background = roundBg(c("#16102E"), 16, c("#7C3AED")); setPadding(dp(14), dp(12), dp(14), dp(12)) }
        box.addView(TextView(this).apply { text = "APPROVAL CHAHIYE"; setTextColor(c("#A78BFA")); textSize = 11f; typeface = Typeface.DEFAULT_BOLD; letterSpacing = 0.15f })
        box.addView(TextView(this).apply { text = p.optString("preview"); setTextColor(c("#E4DBFF")); textSize = 14f; setPadding(0, dp(4), 0, dp(8)) })
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val id = p.getString("id")
        row.addView(btn("Approve") { decide(id, "approve") }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { rightMargin = dp(8) })
        row.addView(btn("Reject", 1) { decide(id, "reject") })
        box.addView(row)
        approvals.addView(box, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) })
    }

    private fun decide(id: String, verb: String) {
        bg {
            val r = Api.call(this, "POST", "/approvals/$id/$verb", JSONObject().put("locked", locked()))
            ui { append("KIRA: " + r.say.ifEmpty { "Network nahi mila." }) }
            OutboxSync.run(this)
            refresh()
        }
    }

    private fun ask(text: String) {
        if (store.token.isEmpty()) { pair(); return }
        append("Boss: $text")
        core.state = CoreView.State.THINKING
        bg {
            val r = Api.call(this, "POST", "/chat", JSONObject().put("text", text).put("locked", locked()))
            val say = if (r.ok) r.json?.optString("say").orEmpty() else if (r.code == 401) "Pairing hat gaya hai. Dobara pair karo." else "Network ya server ka masla hai, Boss."
            ui {
                append("KIRA: $say")
                if (say.isNotEmpty()) { core.state = CoreView.State.SPEAKING; speaker.say(say) } else core.state = CoreView.State.IDLE
                if (r.code == 401) pair()
            }
            OutboxSync.run(this) // a spoken "alarm laga do" is queued on the server; fetch it right away
            refresh()
        }
    }

    private fun listen() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { toast("Mic ki permission do"); return }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) { toast("Is phone par speech recognition nahi hai"); return }
        speaker.stop()
        recognizer?.destroy()
        core.state = CoreView.State.LISTENING
        recognizer = SpeechRecognizer.createSpeechRecognizer(this).also { r ->
            r.setRecognitionListener(object : RecognitionListener {
                override fun onResults(b: Bundle?) {
                    val t = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    if (t.isNullOrBlank()) core.state = CoreView.State.IDLE else ask(t)
                }
                override fun onError(error: Int) { core.state = CoreView.State.IDLE; if (error != SpeechRecognizer.ERROR_NO_MATCH && error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT) toast("Sunne mein dikkat ($error)") }
                override fun onReadyForSpeech(p: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(v: Float) {}
                override fun onBufferReceived(b: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onPartialResults(b: Bundle?) {}
                override fun onEvent(t: Int, p: Bundle?) {}
            })
            r.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang))
        }
    }

    // ---- pairing
    private fun pair() {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(10), dp(20), 0) }
        val server = EditText(this).apply { setText(store.server); hint = "Server URL"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI }
        val code = EditText(this).apply { hint = "Telegram wala 8 akshar ka code"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS }
        box.addView(server); box.addView(code)
        AlertDialog.Builder(this).setTitle("KIRA se judo").setMessage("Telegram par /pair bhejo, jo code aaye wo yahan likho.").setView(box)
            .setPositiveButton("Jodo") { _, _ ->
                store.server = server.text.toString()
                bg {
                    val r = Api.call(this, "POST", "/pair", JSONObject().put("code", code.text.toString()).put("name", Build.MODEL), auth = false)
                    val t = r.json?.optString("token").orEmpty()
                    ui { if (t.isNotEmpty()) { store.token = t; toast("Jud gaya"); append("KIRA: Jud gayi, Boss."); refresh() } else toast("Code galat ya expire ho gaya") }
                }
            }.setNegativeButton("Baad mein", null).show()
    }

    // ---- panels (all need an unlocked phone; the server refuses when locked)
    private fun panel(title: String, path: String) {
        if (store.token.isEmpty()) { pair(); return }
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
            ui { AlertDialog.Builder(this).setTitle(title).setMessage(text).setPositiveButton("Theek hai", null).show() }
        }
    }

    // ---- Phase 7: WhatsApp (reply goes through the approval flow, then the notification's own reply action)
    private fun whatsApp() {
        val list = WaStore.recent.toList()
        if (list.isEmpty()) {
            AlertDialog.Builder(this).setTitle("WhatsApp").setMessage("Abhi koi allowed contact ka message nahi aaya.\n\n1) Settings > Notification access mein KIRA ON karo.\n2) Telegram par /wa allow <naam> bhejo (naam wahi jo WhatsApp mein dikhta hai).")
                .setPositiveButton("Theek hai", null).setNeutralButton("Notification access") { _, _ -> startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }.show()
            return
        }
        AlertDialog.Builder(this).setTitle("Kisko reply?").setItems(list.map { it.say.take(80) }.toTypedArray()) { _, i ->
            val m = list[i]
            val et = EditText(this).apply { hint = "Reply likho (approval ke baad jaayega)" }
            AlertDialog.Builder(this).setTitle("Reply: ${m.contact}").setView(et).setPositiveButton("Approval maango") { _, _ ->
                bg {
                    val r = Api.call(this, "POST", "/wa/draft", JSONObject().put("contact", m.contact).put("text", et.text.toString()).put("key", m.key).put("locked", locked()))
                    ui { append("KIRA: " + r.say.ifEmpty { "Network nahi mila." }) }
                    refresh()
                }
            }.setNegativeButton("Raho", null).show()
        }.show()
    }

    // ---- Phase 10: Live voice and photo/PDF questions
    private fun toggleLive() {
        val l = live
        if (l != null && l.active) { l.stop(); return }
        if (store.token.isEmpty()) { pair(); return }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { toast("Mic ki permission do"); return }
        speaker.stop()
        live = LiveClient(this, object : LiveClient.Listener {
            override fun onState(text: String) { ui { status.text = text; if (text == "Live band") core.state = CoreView.State.IDLE else if (text.startsWith("Live: bolo")) core.state = CoreView.State.LISTENING } }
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

    @Deprecated("simple picker result")
    override fun onActivityResult(req: Int, res: Int, data: Intent?) {
        super.onActivityResult(req, res, data)
        val uri = data?.data ?: return
        if (req == 77 && res == RESULT_OK) startActivity(Intent(this, ShareActivity::class.java).setAction(Intent.ACTION_SEND)
            .setType(contentResolver.getType(uri) ?: "image/*").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
    }

    // ---- Phase 9: meeting mode
    private fun toggleMeeting() {
        val m = meeting
        if (m == null) {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { toast("Mic ki permission do"); return }
            AlertDialog.Builder(this).setTitle("Meeting mode").setMessage("Pehle sabko bata do ki aap notes ke liye record kar rahe ho. Awaaz save ya upload nahi hoti; sirf likha hua text server par jaakar summary banta hai, aur wo text bhi save nahi hota.")
                .setPositiveButton("Shuru karo") { _, _ ->
                    meeting = MeetingRecorder(this) { n -> status.text = "● REC MEETING  ($n akshar)" }.also { it.start() }
                    status.setTextColor(Color.parseColor("#F87171")); status.text = "● REC MEETING"
                    Notifs.ongoing(this, "Meeting record ho rahi hai")
                }.setNegativeButton("Raho", null).show()
        } else {
            val transcript = m.stop(); meeting = null
            status.setTextColor(Color.parseColor("#8F80C4")); Notifs.clearOngoing(this); refresh()
            if (transcript.length < 40) { toast("Kuch khaas sunai nahi diya"); return }
            val title = EditText(this).apply { hint = "Meeting ka naam" }
            AlertDialog.Builder(this).setTitle("Summary banau?").setView(title).setPositiveButton("Banao") { _, _ ->
                core.state = CoreView.State.THINKING
                bg {
                    val r = Api.call(this, "POST", "/meeting", JSONObject().put("title", title.text.toString()).put("transcript", transcript))
                    val s = r.json?.optString("summary").orEmpty()
                    val acts = r.json?.optJSONArray("actions")
                    val text = if (!r.ok) "Summary nahi ban payi (${r.code})." else s + (acts?.let { a -> if (a.length() > 0) "\n\nKaam:\n" + (0 until a.length()).joinToString("\n") { "- " + a.getString(it) } else "" } ?: "")
                    ui { core.state = CoreView.State.IDLE; AlertDialog.Builder(this).setTitle("Meeting summary").setMessage(text).setPositiveButton("Theek hai", null).show() }
                }
            }.setNegativeButton("Chhodo", null).show()
        }
    }

    // ---- settings
    private fun settings() {
        val items = arrayOf("Phone jodo / dobara jodo", "Awaaz badlo (hi-IN voice)", if (store.sleep) "Sleep mode band karo" else "Sleep mode chalu karo (WhatsApp bolna band)",
            "WhatsApp: Notification access", "KIRA STOP / START", "Wake word chalu karo", "Wake word: Picovoice AccessKey daalo")
        AlertDialog.Builder(this).setTitle("Settings").setItems(items) { _, i ->
            when (i) {
                0 -> pair()
                1 -> toast("Awaaz: " + speaker.cycleVoice()).also { speaker.say("Namaste Boss, ye meri nayi awaaz hai.") }
                2 -> { store.sleep = !store.sleep; toast(if (store.sleep) "Sleep mode chalu" else "Sleep mode band") }
                3 -> startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                4 -> AlertDialog.Builder(this).setMessage("KIRA ko rokna hai ya chalu karna hai?").setPositiveButton("STOP") { _, _ -> setStop(true) }.setNegativeButton("START") { _, _ -> setStop(false) }.show()
                6 -> accessKeyDialog()
                5 -> if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) startForegroundService(Intent(this, MicService::class.java)) else toast("Mic ki permission do")
            }
        }.show()
    }

    private fun accessKeyDialog() {
        val et = EditText(this).apply { hint = "Picovoice AccessKey"; setText(store.wakeKey) }
        AlertDialog.Builder(this).setTitle("Wake word").setMessage("Ye key sirf is phone mein save hoti hai (git ya server mein nahi).").setView(et)
            .setPositiveButton("Save") { _, _ -> store.wakeKey = et.text.toString(); toast("Save ho gayi") }.setNegativeButton("Raho", null).show()
    }

    private fun setStop(on: Boolean) { bg { val r = Api.call(this, "POST", "/stop", JSONObject().put("on", on)); ui { toast(if (r.ok) (if (on) "STOP" else "START") else "Nahi hua") } } }
}
