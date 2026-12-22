package com.kira.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.Toast

/** Job site ka normal login, site ke apne page par. Password KIRA ko nahi bheja jata, sirf login ke baad ke cookies. Is page par koi JS bridge nahi hai. */
class SiteLoginActivity : Activity() {
    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        val site = intent.getStringExtra("site").orEmpty()
        val urls = SITES[site] ?: run { finish(); return }
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.allowFileAccess = false
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = r.url.scheme != "https"
        }
        val done = Button(this).apply { text = "Login ho gaya, save karo" }
        done.setOnClickListener {
            // cookies bina login ke bhi hote hain: password box dikh raha ho to login poora nahi hua
            web.evaluateJavascript("!!Array.from(document.querySelectorAll('input[type=password]')).find(e => e.offsetParent)") { onLoginPage ->
                CookieManager.getInstance().flush()
                val cookies = CookieManager.getInstance().getCookie(urls.second).orEmpty()
                val path = Uri.parse(web.url.orEmpty()).path.orEmpty()
                if (onLoginPage == "true" || cookies.isBlank() || path.contains("login", true)) {
                    Toast.makeText(this, "Pehle login poora karo, phir ye button dabao.", Toast.LENGTH_LONG).show()
                } else {
                    setResult(RESULT_OK, Intent().putExtra("site", site).putExtra("cookies", cookies))
                    finish()
                }
            }
        }
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; fitsSystemWindows = true }
        root.addView(done, LinearLayout.LayoutParams(-1, -2))
        root.addView(web, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
        web.loadUrl(urls.first)
    }

    @Deprecated("Activity back handling")
    override fun onBackPressed() {
        if (::web.isInitialized && web.canGoBack()) web.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        if (::web.isInitialized) web.destroy()
        super.onDestroy()
    }

    companion object {
        /** site -> (login page, jiske cookies chahiye). src/jobs/sessions.ts wali hi list. */
        val SITES = mapOf(
            "naukri" to ("https://www.naukri.com/nlogin/login" to "https://www.naukri.com/"),
            "internshala" to ("https://internshala.com/login/user" to "https://internshala.com/"),
            "foundit" to ("https://www.foundit.in/rio/login" to "https://www.foundit.in/"),
            "shine" to ("https://www.shine.com/login/" to "https://www.shine.com/"),
        )
    }
}
