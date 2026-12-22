package com.kira.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.Toast

/**
 * v5.1: the FULL web dashboard inside the app (every tab and control), already logged in with this phone's own device token.
 * Safety:
 *  - Only the KIRA server's own https origin is loaded here; any other link opens in the normal browser.
 *  - The token is handed to the page through KiraApp.token(), and only while the page on screen is the KIRA server.
 *  - Not shown over the lock screen (no showWhenLocked), so personal data stays behind the phone lock.
 */
class DashActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var bar: ProgressBar
    private lateinit var store: Store
    private var origin = ""
    @Volatile private var pageOrigin = ""
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private var pendingSave: String? = null

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun originOf(u: String?): String = try {
        val x = Uri.parse(u ?: "")
        if (x.scheme == "https" && !x.host.isNullOrEmpty()) "https://" + x.host!!.lowercase() + (if (x.port > 0) ":" + x.port else "") else ""
    } catch (_: Exception) { "" }

    private fun has(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

    /** Called by the dashboard's JavaScript (window.KiraApp). Runs on a WebView background thread. */
    inner class Bridge {
        @JavascriptInterface fun token(): String = if (origin.isNotEmpty() && pageOrigin == origin) store.token else ""
        @JavascriptInterface fun isApp(): Boolean = true
        @JavascriptInterface fun siteLogin(site: String) {
            if (pageOrigin != origin || site !in SiteLoginActivity.SITES) return
            runOnUiThread { startActivityForResult(Intent(this@DashActivity, SiteLoginActivity::class.java).putExtra("site", site), REQ_LOGIN) }
        }
        @JavascriptInterface fun close() { runOnUiThread { finish() } }
        /** "Logout" inside the in-app dashboard logs this phone out (same as Settings > Phone jodo). */
        @JavascriptInterface fun logout() {
            if (pageOrigin != origin) return
            runOnUiThread { store.token = ""; Toast.makeText(this@DashActivity, "Logout ho gaya. App mein dobara jodo.", Toast.LENGTH_LONG).show(); finish() }
        }
        /** Downloads (backup, CSV, chat) come here as text; the user picks where to save. */
        @JavascriptInterface fun save(name: String, mime: String, text: String) {
            if (pageOrigin != origin || text.length > 8_000_000) return
            runOnUiThread {
                pendingSave = text
                val i = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime.ifBlank { "text/plain" }).putExtra(Intent.EXTRA_TITLE, name.take(80).ifBlank { "kira.txt" })
                try { startActivityForResult(i, REQ_SAVE) } catch (_: Exception) { pendingSave = null; Toast.makeText(this@DashActivity, "Save nahi ho paya", Toast.LENGTH_SHORT).show() }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        store = Store(this)
        origin = originOf(store.server)
        if (origin.isEmpty() || store.token.isEmpty()) {
            Toast.makeText(this, "Pehle app ko KIRA se jodo (Settings > Phone jodo).", Toast.LENGTH_LONG).show(); finish(); return
        }
        val bg = Theme.bg
        window.statusBarColor = bg; window.navigationBarColor = bg

        val root = FrameLayout(this).apply { setBackgroundColor(bg) }
        root.setOnApplyWindowInsetsListener { v, ins ->
            if (Build.VERSION.SDK_INT >= 35) { // Android 15 is edge-to-edge: keep the page clear of the bars and the keyboard
                val bars = ins.getInsets(android.view.WindowInsets.Type.systemBars()); val ime = ins.getInsets(android.view.WindowInsets.Type.ime())
                v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            } else v.setPadding(ins.systemWindowInsetLeft, ins.systemWindowInsetTop, ins.systemWindowInsetRight, ins.systemWindowInsetBottom)
            ins
        }

        web = WebView(this).apply { setBackgroundColor(bg) }
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false // KIRA's spoken replies
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setGeolocationEnabled(true)
            userAgentString = "$userAgentString KiraApp/5.1"
        }
        web.addJavascriptInterface(Bridge(), "KiraApp")

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (originOf(r.url.toString()) == origin) return false
                // Only ordinary web/mail/phone links leave the app; intent:, file:, content:, javascript: and custom schemes are dropped.
                if (r.url.scheme?.lowercase() in setOf("https", "http", "mailto", "tel")) {
                    try { startActivity(Intent(Intent.ACTION_VIEW, r.url)) } catch (_: Exception) { }
                }
                return true
            }
            override fun onPageStarted(v: WebView, url: String?, favicon: Bitmap?) { pageOrigin = originOf(url); bar.visibility = View.VISIBLE }
            override fun onPageFinished(v: WebView, url: String?) { bar.visibility = View.GONE }
            override fun onReceivedError(v: WebView, req: WebResourceRequest, err: WebResourceError) {
                if (!req.isForMainFrame) return
                pageOrigin = ""
                v.loadDataWithBaseURL(null, OFFLINE_HTML, "text/html", "utf-8", null)
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(r: PermissionRequest) {
                val mine = originOf(r.origin.toString()) == origin
                val ok = r.resources.filter { it == PermissionRequest.RESOURCE_AUDIO_CAPTURE && has(Manifest.permission.RECORD_AUDIO) }
                runOnUiThread { if (mine && ok.isNotEmpty()) r.grant(ok.toTypedArray()) else r.deny() }
            }
            override fun onGeolocationPermissionsShowPrompt(o: String?, cb: GeolocationPermissions.Callback) {
                cb.invoke(o, originOf(o) == origin && has(Manifest.permission.ACCESS_FINE_LOCATION), false)
            }
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: WebChromeClient.FileChooserParams): Boolean {
                fileCb?.onReceiveValue(arrayOf()); fileCb = cb
                return try { startActivityForResult(p.createIntent(), REQ_FILE); true } catch (_: Exception) { fileCb = null; false }
            }
            override fun onProgressChanged(v: WebView, p: Int) { bar.progress = p }
        }

        bar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; isIndeterminate = false }
        root.addView(web, FrameLayout.LayoutParams(-1, -1))
        root.addView(bar, FrameLayout.LayoutParams(-1, dp(3)))
        setContentView(root)

        val tab = intent?.getStringExtra("tab")?.filter { it.isLetter() }.orEmpty().ifEmpty { "home" }
        if (b == null) web.loadUrl("$origin/dashboard/#${tab.lowercase()}") else web.restoreState(b)
    }

    override fun onSaveInstanceState(out: Bundle) { super.onSaveInstanceState(out); if (::web.isInitialized) web.saveState(out) }

    @Deprecated("Activity back handling; fine for minSdk 26")
    override fun onBackPressed() {
        if (::web.isInitialized && web.canGoBack()) web.goBack() else super.onBackPressed()
    }

    @Deprecated("startActivityForResult API; fine for minSdk 26")
    override fun onActivityResult(req: Int, res: Int, data: Intent?) {
        super.onActivityResult(req, res, data)
        when (req) {
            REQ_FILE -> { fileCb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data) ?: arrayOf()); fileCb = null }
            REQ_LOGIN -> {
                val site = data?.getStringExtra("site")
                val cookies = data?.getStringExtra("cookies")
                if (res == RESULT_OK && site != null && cookies != null && pageOrigin == origin) {
                    web.evaluateJavascript("window.kiraSiteCookies && window.kiraSiteCookies(${org.json.JSONObject.quote(site)}, ${org.json.JSONObject.quote(cookies)})", null)
                }
            }
            REQ_SAVE -> {
                val text = pendingSave; pendingSave = null
                val uri = data?.data
                if (res == RESULT_OK && uri != null && text != null) {
                    bg {
                        val ok = try { contentResolver.openOutputStream(uri)?.use { it.write(text.toByteArray()) }; true } catch (_: Exception) { false }
                        runOnUiThread { Toast.makeText(this, if (ok) "Save ho gaya" else "Save nahi ho paya", Toast.LENGTH_SHORT).show() }
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        if (::web.isInitialized) { web.removeJavascriptInterface("KiraApp"); web.destroy() }
        super.onDestroy()
    }

    companion object {
        private const val REQ_FILE = 71
        private const val REQ_SAVE = 72
        private const val REQ_LOGIN = 73
        private const val OFFLINE_HTML = "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>" +
            "<body style='margin:0;min-height:100vh;display:grid;place-items:center;background:#05060a;color:#eef0f6;font:15px system-ui;text-align:center;padding:24px'>" +
            "<div><div style='font-size:40px'>&#9729;</div><h2 style='margin:12px 0 6px'>Server tak nahi pahunch paya</h2>" +
            "<p style='color:#9aa3b8'>Internet dekho, phir peeche jaake Dashboard dobara kholo.</p></div></body>"
    }
}
