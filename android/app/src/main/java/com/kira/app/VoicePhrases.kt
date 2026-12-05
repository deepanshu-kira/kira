package com.kira.app

import android.content.Context
import java.io.File
import java.nio.ByteBuffer

/**
 * v5.8.7: KIRA's fixed offline replies, saved once in the server voice and played from the phone after that
 * (no internet, no quota). Kept apart from the rolling voice cache, so they are never pushed out by newer sentences.
 * Each pair is (roman, Hindi), copied word for word from OfflineBrain: a reply whose wording changes there must change here too.
 * Replies that contain a time, name or amount are different every time and cannot be prepared.
 */
object VoicePhrases {
    val PAIRS: List<Pair<String, String>> = listOf(
        "Haan Boss, boliye." to "हाँ बॉस, बोलिए।",
        "Kitni der ka timer? Aise bolo: '10 minute ka timer'." to "कितनी देर का टाइमर? ऐसे बोलो: दस मिनट का टाइमर।",
        "Kab yaad dilau? Aise bolo: '10 minute baad chai ka reminder' ya 'kal subah 9 baje reminder doodh'." to "कब याद दिलाऊँ? ऐसे बोलो: दस मिनट बाद चाय का रिमाइंडर।",
        "Kitne baje ka alarm? Aise bolo: 'subah 6 baje alarm laga do'." to "कितने बजे का अलार्म? ऐसे बोलो: सुबह छह बजे अलार्म लगा दो।",
        "Timer 1 second se 24 ghante ke beech ka hi lag sakta hai." to "टाइमर एक सेकंड से चौबीस घंटे के बीच का ही लग सकता है।",
        "Volume badal nahi payi." to "वॉल्यूम नहीं बदल पाई।",
        "Android ne ringer badalne ki ijazat nahi di (Do Not Disturb ki setting dekho)." to "एंड्रॉइड ने रिंगर बदलने की इजाज़त नहीं दी।",
        "Phone vibrate mode par hai. (Poora silent Android ke Do Not Disturb se hota hai.)" to "फ़ोन वाइब्रेट मोड पर है।",
        "Ringer wapas normal kar diya." to "रिंगर वापस नॉर्मल कर दिया।",
        "Kise call karna hai? Aise bolo: 'Rahul ko call karo'." to "किसे कॉल करना है? ऐसे बोलो: राहुल को कॉल करो।",
        "Kisko SMS bhejna hai? Aise bolo: 'Mummy ko sms bhejo ki ghar aa raha hoon'." to "किसको एसएमएस भेजना है? ऐसे बोलो: मम्मी को एसएमएस भेजो कि घर आ रहा हूँ।",
        "Naam se SMS ke liye Contacts ki permission chahiye. Number bolkar bhi SMS ho sakta hai." to "नाम से एसएमएस के लिए कॉन्टैक्ट्स की अनुमति चाहिए।",
        "Location ki permission nahi hai. App ki settings mein de do." to "लोकेशन की अनुमति नहीं है।",
        "Abhi location nahi mil rahi. Location on karke dobara poochho." to "अभी लोकेशन नहीं मिल रही।",
        "BMI ke liye aise bolo: 'BMI 70 kg 170 cm'." to "बीएमआई के लिए ऐसे बोलो: बीएमआई सत्तर किलो एक सौ सत्तर सेंटीमीटर।",
        "Sikka: Heads (chit)." to "सिक्का: चित।",
        "Sikka: Tails (pat)." to "सिक्का: पट।",
        "Koi baat nahi, Boss." to "कोई बात नहीं, बॉस।",
        "Namaste Boss, bataiye." to "नमस्ते बॉस, बताइए।",
        "Offline entries ki limit (300) poori ho gayi. Pehle net on karke sync karo." to "ऑफलाइन एंट्री की सीमा पूरी हो गई। पहले नेट ऑन करके सिंक करो।",
        "Phone lock hai. Unlock karke dobara poochho." to "फ़ोन लॉक है। अनलॉक करके दोबारा पूछो।",
        "Offline copy abhi bani nahi hai. Ek baar net par app kholo (phone unlock rakhna), phir ye bina net ke bhi padh sakti hoon." to "ऑफलाइन कॉपी अभी बनी नहीं है। एक बार नेट पर ऐप खोलो।",
    )

    /** File name for one sentence in one persona's voice (also used by the rolling cache). */
    fun key(persona: String, text: String): String =
        java.security.MessageDigest.getInstance("SHA-1").digest((persona + "|" + text).toByteArray()).joinToString("") { "%02x".format(it) }

    private fun file(ctx: Context, persona: String, text: String) = File(File(ctx.filesDir, "voicephrases"), key(persona, text))

    /** The saved audio (16-bit mono PCM, sample rate) of a fixed reply, or null. */
    fun get(ctx: Context, persona: String, text: String): Pair<ByteArray, Int>? = try {
        val f = file(ctx, persona, text)
        val b = if (f.exists()) f.readBytes() else null
        if (b == null || b.size <= 4) null else Pair(b.copyOfRange(4, b.size), ByteBuffer.wrap(b, 0, 4).int)
    } catch (e: Exception) { null }

    /** Stored under both spellings: the app speaks the roman or the Hindi one, depending on the chosen language. */
    fun put(ctx: Context, persona: String, pair: Pair<String, String>, pcm: ByteArray, rate: Int): Boolean = try {
        val data = ByteBuffer.allocate(4).putInt(rate).array() + pcm
        for (text in listOf(pair.first, pair.second)) {
            val f = file(ctx, persona, text); f.parentFile?.mkdirs()
            val tmp = File(f.path + ".tmp"); tmp.writeBytes(data)
            check(tmp.renameTo(f)) // a half-written file is never played
        }
        true
    } catch (e: Exception) { false }

    fun missing(ctx: Context, persona: String) = PAIRS.filter { !file(ctx, persona, it.first).exists() || !file(ctx, persona, it.second).exists() }

    fun clear(ctx: Context) { File(ctx.filesDir, "voicephrases").deleteRecursively() }
}
