package com.kira.app

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService

/**
 * v5.8.1: makes KIRA selectable as the phone's digital assistant
 * (Settings > Apps > Default apps > Digital assistant app). Without a VoiceInteractionService Android hides the app from that list.
 * Calling the assistant (home long-press, power-button hold, "assist" gesture) opens KIRA and starts the mic.
 */
class KiraAssistService : VoiceInteractionService()

class KiraSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession = KiraSession(this)
}

class KiraSession(ctx: Context) : VoiceInteractionSession(ctx) {
    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        val i = Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("listen", true)
        try { startAssistantActivity(i) } catch (e: Exception) { try { context.startActivity(i) } catch (e2: Exception) {} }
        hide()
    }
}
