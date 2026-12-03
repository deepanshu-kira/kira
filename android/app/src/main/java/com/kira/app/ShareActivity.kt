package com.kira.app

import android.app.Activity
import android.app.KeyguardManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import org.json.JSONObject

/** Android "Share" target: send a link, text, photo, screenshot or PDF to KIRA and get a short answer. Uses the same dark popup as the app. */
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
            val q = Hud.input(this, "Kya poochhna hai? (khali = chhota summary)", multiline = true)
            Hud(this).title("KIRA se poochho").view(q)
                .positive("Poochho") {
                    Toast.makeText(this, "KIRA dekh rahi hai...", Toast.LENGTH_SHORT).show()
                    Vision.ask(this, uri, q.text.toString(), locked) { show(it) }
                }
                .neutral("Ye bill hai") { confirmBill(uri, locked) }
                .negative("Raho") { finish() }
                .onCancel { finish() }.show()
        }
    }

    /** Bill photo: the server reads it into a draft. Boss must confirm that no card/bank number is visible first. */
    private fun confirmBill(uri: Uri, locked: Boolean) {
        Hud(this).title("Bill ki photo").message("Photo mein card ya bank number nahi dikh raha? (Dikh raha ho to pehle photo crop karke bhejo.)")
            .positive("Haan, nahi dikh raha") {
                Toast.makeText(this, "KIRA bill padh rahi hai...", Toast.LENGTH_SHORT).show()
                Vision.bill(this, uri, locked) { show(it) }
            }
            .negative("Raho") { finish() }
            .onCancel { finish() }.show()
    }

    private fun show(answer: String) = runOnUiThread {
        if (isFinishing || isDestroyed) return@runOnUiThread
        Speaker.get(this).say(answer)
        val shown = Hud(this).title("KIRA").message(answer.ifBlank { "Jawab nahi mil paya, dobara try karo." })
            .positive("Theek hai") { finish() }
            .neutral("Yaad rakho") { bg { Api.call(this, "POST", "/facts", JSONObject().put("text", answer.take(380))) }; finish() }
            .onCancel { finish() }.show()
        if (shown == null) finish()
    }

    override fun onDestroy() { Hud.dismissCurrent(); super.onDestroy() }
}
