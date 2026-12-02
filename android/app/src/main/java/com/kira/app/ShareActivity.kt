package com.kira.app

import android.app.Activity
import android.app.AlertDialog
import android.app.KeyguardManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.EditText
import android.widget.Toast
import org.json.JSONObject

/** Android "Share" target: send a link, text, photo, screenshot or PDF to KIRA and get a short answer. */
class ShareActivity : Activity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        if (Store(this).token.isEmpty()) { Toast.makeText(this, "Pehle KIRA app mein pair karo", Toast.LENGTH_LONG).show(); finish(); return }
        val locked = (getSystemService(KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked
        val type = intent.type ?: ""
        if (intent.action != Intent.ACTION_SEND) { finish(); return }
        if (type.startsWith("text/")) {
            val text = intent.getStringExtra(Intent.EXTRA_TEXT).orEmpty()
            if (text.isBlank()) { finish(); return }
            Toast.makeText(this, "KIRA padh rahi hai...", Toast.LENGTH_SHORT).show()
            Vision.share(this, text, locked) { show(it) }
        } else {
            val uri: Uri? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_STREAM)
            if (uri == null) { finish(); return }
            val q = EditText(this).apply { hint = "Kya poochhna hai? (khali = chhota summary)" }
            AlertDialog.Builder(this).setTitle("KIRA se poochho").setView(q)
                .setPositiveButton("Poochho") { _, _ -> Toast.makeText(this, "KIRA dekh rahi hai...", Toast.LENGTH_SHORT).show(); Vision.ask(this, uri, q.text.toString(), locked) { show(it) } }
                .setNegativeButton("Raho") { _, _ -> finish() }.setOnCancelListener { finish() }.show()
        }
    }

    private fun show(answer: String) = runOnUiThread {
        Speaker.get(this).say(answer)
        AlertDialog.Builder(this).setTitle("KIRA").setMessage(answer)
            .setPositiveButton("Theek hai") { _, _ -> finish() }
            .setNeutralButton("Yaad rakho") { _, _ -> bg { Api.call(this, "POST", "/facts", JSONObject().put("text", answer.take(380))) }; finish() }
            .setOnCancelListener { finish() }.show()
    }
}
