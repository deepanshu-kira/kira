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
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject

/** KIRA HUD: glowing core, chat, approvals, and panels. Built in code on purpose (no libraries, nothing to configure). */
class MainActivity : Activity() {
    companion object { @Volatile var visible = false; private const val CAMERA_REQ = 80 }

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
    /** Runs on the screen thread, but not after the screen is gone (a late popup used to crash the app). */
    private fun ui(block: () -> Unit) = runOnUiThread { if (!isFinishing && !isDestroyed) block() }
    private var cameraUri: Uri? = null

    private fun c(hex: String) = Color.parseColor(hex)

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
        else { setTextColor(Color.WHITE); background = roundBg(c("#7A5CFF"), 12) }
        setPadding(dp(18), dp(8), dp(18), dp(8)); setOnClickListener { onClick() }
    }

    private fun chip(label: String, onClick: () -> Unit) = TextView(this).apply {
        text = label; textSize = 13f; setTextColor(c("#D8F6FF")); gravity = Gravity.CENTER
        background = roundBg(c("#06182A"), 20, c("#0B5A6E"))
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

        window.statusBarColor = c("#02040A"); window.navigationBarColor = c("#02040A")
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(c("#02040A")); setPadding(dp(14), dp(28), dp(14), dp(12)) }
        root.setOnApplyWindowInsetsListener { v, ins -> v.setPadding(dp(14), ins.systemWindowInsetTop + dp(8), dp(14), ins.systemWindowInsetBottom + dp(10)); ins }

        val title = TextView(this).apply { text = "K I R A"; setTextColor(c("#00F0FF")); textSize = 18f; typeface = Typeface.MONOSPACE; setTypeface(typeface, Typeface.BOLD); letterSpacing = 0.3f; setShadowLayer(14f, 0f, 0f, c("#00F0FF")) }
        status = TextView(this).apply {
            setTextColor(c("#6F93A8")); textSize = 11f; gravity = Gravity.CENTER
            background = roundBg(c("#061020"), 20, c("#0A3A4A")); setPadding(dp(12), dp(5), dp(12), dp(5))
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
            "\uD83C\uDF99 Live" to { toggleLive() }, "\uD83D\uDDBC Photo/PDF" to { pickMedia() }, "\uD83D\uDCF7 Camera" to { takePhoto() }, "\u25B6 YouTube" to { ytFlow() },
            "\uD83D\uDCAC WhatsApp" to { whatsApp() }, "\uD83D\uDCDD Meeting" to { toggleMeeting() }, "\u2699 Settings" to { settings() },
        )) panels.addView(chip(name, fn), LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { rightMargin = dp(8) })
        val panelScroll = HorizontalScrollView(this).apply { addView(panels); isHorizontalScrollBarEnabled = false }

        input = EditText(this).apply {
            hint = "Likho ya bolo..."; setHintTextColor(c("#4F7387")); setTextColor(Color.WHITE); textSize = 15f
            background = null; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES; maxLines = 3
        }
        val sendB = roundBtn("\u27A4", c("#7A5CFF")) { val t = input.text.toString().trim(); if (t.isNotEmpty()) { input.setText(""); ask(t) } }
        val micB = roundBtn("\uD83C\uDFA4", c("#00A3B4")) { listen() }.apply { setOnLongClickListener { lang = if (lang == "hi-IN") "en-IN" else "hi-IN"; toast("Bhasha: $lang"); true } }
        val langB = roundBtn("\u0939\u093F\u0902", c("#061020")) { }.apply {
            textSize = 13f; typeface = Typeface.DEFAULT_BOLD; setTextColor(c("#00F0FF")); background = roundBg(c("#061020"), 20, c("#0B5A6E"), false)
            setOnClickListener { lang = if (lang == "hi-IN") "en-IN" else "hi-IN"; text = if (lang == "hi-IN") "\u0939\u093F\u0902" else "EN"; toast(if (lang == "hi-IN") "Bolne ki bhasha: Hindi" else "Bolne ki bhasha: English") }
        }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            background = roundBg(c("#030C18"), 10, c("#00F0FF")); setPadding(dp(16), dp(4), dp(6), dp(4))
        }
        bar.addView(input, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(langB, LinearLayout.LayoutParams(dp(42), dp(42)).apply { rightMargin = dp(6) })
        bar.addView(micB, LinearLayout.LayoutParams(dp(42), dp(42)).apply { rightMargin = dp(6) })
        bar.addView(sendB, LinearLayout.LayoutParams(dp(42), dp(42)))

        root.addView(head)
        root.addView(bar, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
        root.addView(panelScroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8); bottomMargin = dp(4) })
        root.addView(core, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 0.75f))
        root.addView(approvals)
        root.addView(logScroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1.5f))
        setContentView(root)

        // Ask for permissions FIRST and open the pairing popup only afterwards, so the two popups never fight for the screen.
        val need = buildList { add(Manifest.permission.RECORD_AUDIO); if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS) }
            .filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (need.isEmpty()) afterPermissions() else requestPermissions(need.toTypedArray(), 1)
    }

    private fun afterPermissions() {
        if (store.token.isEmpty()) pair() else append("KIRA: Namaste Boss. Likho ya bolo, main sun rahi hoon.")
    }

    override fun onRequestPermissionsResult(req: Int, perms: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(req, perms, results)
        if (req == 1) afterPermissions()
    }

    override fun onResume() {
        super.onResume(); visible = true
        WaStore.ensureBound(this) // reconnect the WhatsApp reader if Android dropped it
        refresh()
        if (intent?.getBooleanExtra("listen", false) == true) { intent.removeExtra("listen"); listen() }
        if (intent?.getBooleanExtra("ytgo", false) == true) { intent.removeExtra("ytgo"); ytContinue() }
    }
    override fun onPause() { visible = false; live?.stop(); super.onPause() } // Live mic is only on while the app is on screen
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); intent = i }
    override fun onDestroy() { Hud.dismissCurrent(); recognizer?.destroy(); meeting?.stop(); Notifs.clearOngoing(this); super.onDestroy() }

    private fun toast(t: String) = Toast.makeText(this, t, Toast.LENGTH_SHORT).show()
    private fun append(t: String) {
        val mine = t.startsWith("Boss:")
        val body = t.removePrefix("Boss:").removePrefix("KIRA:").trim()
        val bubble = TextView(this).apply {
            text = body; textSize = 15f; setTextColor(Color.WHITE)
            maxWidth = (resources.displayMetrics.widthPixels * 0.8f).toInt()
            background = if (mine) roundBg(c("#0A2A38"), 8, c("#00F0FF")) else roundBg(c("#150A2E"), 8, c("#FF2BD6"))
            setPadding(dp(14), dp(10), dp(14), dp(10))
        }
        log.addView(bubble, 0, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            gravity = if (mine) Gravity.END else Gravity.START; bottomMargin = dp(8)
        })
        logScroll.post { logScroll.fullScroll(View.FOCUS_UP) }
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
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; background = roundBg(c("#0A1428"), 16, c("#FF2BD6")); setPadding(dp(14), dp(12), dp(14), dp(12)) }
        box.addView(TextView(this).apply { text = "APPROVAL CHAHIYE"; setTextColor(c("#FF2BD6")); textSize = 11f; typeface = Typeface.DEFAULT_BOLD; letterSpacing = 0.15f })
        box.addView(TextView(this).apply { text = p.optString("preview"); setTextColor(c("#D8F6FF")); textSize = 14f; setPadding(0, dp(4), 0, dp(8)) })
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
            val spoken = if (r.ok) r.json?.optString("spoken").orEmpty().ifEmpty { say } else say
            ui {
                append("KIRA: $say")
                if (say.isNotEmpty()) { core.state = CoreView.State.SPEAKING; speaker.say(spoken) } else core.state = CoreView.State.IDLE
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
                    input.setText("")
                    if (t.isNullOrBlank()) core.state = CoreView.State.IDLE else ask(t)
                }
                override fun onError(error: Int) { core.state = CoreView.State.IDLE; if (error != SpeechRecognizer.ERROR_NO_MATCH && error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT) toast("Sunne mein dikkat ($error)") }
                override fun onReadyForSpeech(p: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(v: Float) {}
                override fun onBufferReceived(b: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onPartialResults(b: Bundle?) { b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let { input.setText(it); input.setSelection(it.length) } }
                override fun onEvent(t: Int, p: Bundle?) {}
            })
            r.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false).putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1))
        }
    }

    // ---- pairing
    private fun pair() {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val server = Hud.input(this, "Server URL", initial = store.server).apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI }
        val code = Hud.input(this, "Telegram wala 8 akshar ka code").apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS }
        box.addView(server, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) })
        box.addView(code, LinearLayout.LayoutParams(-1, -2))
        Hud(this).title("KIRA se judo").message("Telegram par /pair bhejo, jo code aaye wo yahan likho.").view(box)
            .positive("Jodo") {
                store.server = server.text.toString()
                bg {
                    val r = Api.call(this, "POST", "/pair", JSONObject().put("code", code.text.toString().trim()).put("name", Build.MODEL), auth = false)
                    val t = r.json?.optString("token").orEmpty()
                    ui { if (t.isNotEmpty()) { store.token = t; toast("Jud gaya"); append("KIRA: Jud gayi, Boss."); refresh() } else toast("Code galat ya expire ho gaya") }
                }
            }.negative("Baad mein").show()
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
        val tail = if (list.isEmpty()) "\n\nAbhi koi allowed contact ka message nahi aaya.\nTelegram par /wa allow <naam> bhejo (naam wahi jo WhatsApp mein dikhta hai; emoji ho to bhi chalega)."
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
        val short = CheckBox(this).apply { text = "Ye YouTube Short hai (vertical, 3 min tak)"; isChecked = info.short; setTextColor(Color.parseColor("#D8F6FF")); textSize = 13f }
        val names = listOf("Private", "Unlisted", "Public")
        val priv = RadioGroup(this).apply { orientation = RadioGroup.HORIZONTAL }
        names.forEachIndexed { i, n -> priv.addView(RadioButton(this).apply { text = n; id = 1000 + i; setTextColor(Color.parseColor("#D8F6FF")); textSize = 13f }) }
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
        }
    }

    // ---- Phase 9: meeting mode
    private fun toggleMeeting() {
        val m = meeting
        if (m == null) {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { toast("Mic ki permission do"); return }
            Hud(this).title("Meeting mode").message("Pehle sabko bata do ki aap notes ke liye record kar rahe ho. Awaaz save ya upload nahi hoti; sirf likha hua text server par jaakar summary banta hai, aur wo text bhi save nahi hota.")
                .positive("Shuru karo") {
                    meeting = MeetingRecorder(this) { n -> status.text = "● REC MEETING  ($n akshar)" }.also { it.start() }
                    status.setTextColor(Color.parseColor("#F87171")); status.text = "● REC MEETING"
                    Notifs.ongoing(this, "Meeting record ho rahi hai")
                }.negative("Raho").show()
        } else {
            val transcript = m.stop(); meeting = null
            status.setTextColor(Color.parseColor("#6F93A8")); Notifs.clearOngoing(this); refresh()
            if (transcript.length < 40) { toast("Kuch khaas sunai nahi diya"); return }
            val title = Hud.input(this, "Meeting ka naam")
            Hud(this).title("Summary banau?").view(title).positive("Banao") {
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

    // ---- settings
    private fun settings() {
        val items = listOf<Pair<String, () -> Unit>>(
            "Phone jodo / dobara jodo" to { pair() },
            "Awaaz badlo (phone ki Hindi voice, backup)" to { toast("Awaaz: " + speaker.cycleVoice()); speaker.say("नमस्ते बॉस, मैं किरा हूँ।") },
            (if (store.sleep) "Sleep mode band karo" else "Sleep mode chalu karo (WhatsApp bolna band)") to { store.sleep = !store.sleep; toast(if (store.sleep) "Sleep mode chalu" else "Sleep mode band") },
            "WhatsApp: jaanch aur setup" to { whatsApp() },
            "KIRA STOP / START" to { Hud(this).message("KIRA ko rokna hai ya chalu karna hai?").danger("STOP") { setStop(true) }.positive("START") { setStop(false) }.show() },
            "Wake word chalu karo" to { if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) startForegroundService(Intent(this, MicService::class.java)) else toast("Mic ki permission do") },
            "Wake word: Picovoice AccessKey daalo" to { accessKeyDialog() },
        )
        Hud(this).title("Settings").items(items.map { it.first }) { i -> items[i].second() }.show()
    }

    private fun accessKeyDialog() {
        val et = Hud.input(this, "Picovoice AccessKey", initial = store.wakeKey)
        Hud(this).title("Wake word").message("Ye key sirf is phone mein save hoti hai (git ya server mein nahi).").view(et)
            .positive("Save") { store.wakeKey = et.text.toString(); toast("Save ho gayi") }.negative("Raho").show()
    }

    private fun setStop(on: Boolean) { bg { val r = Api.call(this, "POST", "/stop", JSONObject().put("on", on)); ui { toast(if (r.ok) (if (on) "STOP" else "START") else "Nahi hua") } } }
}
