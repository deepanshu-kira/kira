package com.kira.app

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

/**
 * Meeting mode: keeps the phone's speech recogniser running and collects the text. Audio is never saved or uploaded; only the
 * transcript goes to the Worker, which keeps just a summary. Android's recogniser is made for short phrases, so it restarts after
 * every pause and can miss words; treat the result as notes, not a record. Call from the main thread.
 */
class MeetingRecorder(private val ctx: Context, private val onProgress: (Int) -> Unit) {
    private var rec: SpeechRecognizer? = null
    private val text = StringBuilder()
    private var running = false
    private val handler = Handler(Looper.getMainLooper())

    fun start() { running = true; listen() }

    fun stop(): String {
        running = false
        rec?.destroy(); rec = null
        return text.toString().trim()
    }

    private fun listen() {
        if (!running) return
        val r = SpeechRecognizer.createSpeechRecognizer(ctx)
        rec = r
        r.setRecognitionListener(object : RecognitionListener {
            override fun onResults(b: Bundle?) {
                b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let { text.append(it).append(". "); onProgress(text.length) }
                again()
            }
            override fun onError(error: Int) {
                if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) { running = false; return }
                again()
            }
            override fun onReadyForSpeech(p: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(v: Float) {}
            override fun onBufferReceived(b: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(b: Bundle?) {}
            override fun onEvent(t: Int, p: Bundle?) {}
        })
        r.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "hi-IN"))
    }

    private fun again() {
        rec?.destroy(); rec = null
        handler.postDelayed({ listen() }, 300)
    }
}
