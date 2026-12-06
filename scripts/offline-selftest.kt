// Pure-logic self-test of the offline brain (no phone, no Context). Run by scripts/android-check.sh.
import com.kira.app.*
import java.time.*

private var failed = 0
private fun check(name: String, ok: Boolean) { if (!ok) { failed++; println("FAIL: $name") } }

fun main() {
    val now = ZonedDateTime.of(2026, 12, 4, 21, 30, 0, 0, ZoneId.of("Asia/Kolkata"))
    OfflineBrain.nowProvider = { now }
    val cls = OfflineBrain::class.java
    val inst = cls.getDeclaredField("INSTANCE").get(null)
    fun priv(n: String) = cls.declaredMethods.first { it.name == n }.also { it.isAccessible = true }
    val calc = priv("calcRoute")
    fun say(c: String) = (calc.invoke(inst, c, OText.tokens(c), false) as OReply?)?.say
    val clean = priv("clean"); val bmi = priv("bmiRoute"); val clk = priv("clockRoute")
    fun bmiSay(c: String) = (bmi.invoke(inst, OText.tokens(clean.invoke(inst, c) as String), false) as OReply?)?.say
    fun clockSay(c: String) = (clk.invoke(inst, OText.tokens(clean.invoke(inst, c) as String), now, false) as OReply?)?.say
    val qk = priv("quickKind")
    fun kind(c: String): String? = try { (qk.invoke(inst, null, c) as Pair<*, *>?)?.first as String? } catch (e: java.lang.reflect.InvocationTargetException) { "habit-path" }
    val see = priv("asksToSee")
    fun sees(c: String) = see.invoke(inst, c) as Boolean
    fun at(c: String, alarm: Boolean = true) = OTime.parseWhen(OText.tokens(c), now, true, alarm, alarm)

    // Every Roman number word must read back as its own value ("teen" is 3, once read as 10 by mistake).
    val f = Nums::class.java.getDeclaredField("ROMAN"); f.isAccessible = true
    @Suppress("UNCHECKED_CAST") val roman = f.get(Nums) as Map<Int, List<String>>
    for ((v, ws) in roman) for (w in ws) check("number word $w = $v", Nums.at(OText.tokens(w), 0)?.first == v)
    check("English ten = 10", Nums.at(OText.tokens("ten"), 0)?.first == 10)

    check("teen baje alarm = 3:00", at("teen baje alarm")?.let { it.hour == 3 && it.minute == 0 } == true)
    check("sawa teen baje = 3:15", at("sawa teen baje alarm")?.let { it.hour == 3 && it.minute == 15 } == true)
    check("teen minute ka timer = 3 min", at("teen minute ka timer", false)?.let { Duration.between(now, it.at).seconds == 180L && it.relative } == true)
    check("subah 6 baje alarm", at("subah 6 baje alarm laga do")?.let { it.hour == 6 && it.at.toLocalDate() == now.toLocalDate().plusDays(1) } == true)
    check("roz raat 10 baje = every day", at("roz raat 10 baje alarm")?.let { it.hour == 22 && it.repeatMask == 127 } == true)
    check("dedh ghante baad = 90 min", at("dedh ghante baad chai ka reminder", false)?.let { Duration.between(now, it.at).seconds == 5400L } == true)
    check("paune do baje = 1:45", at("paune do baje alarm")?.let { it.hour == 1 && it.minute == 45 } == true)

    check("somvar se shukravar = Mon-Fri", at("somvar se shukravar subah 7 baje alarm")?.repeatMask == 0b0111110)
    check("monday to friday", at("alarm monday to friday 7 am")?.repeatMask == 0b0111110)
    check("shanivar se somvar wraps", at("shanivar se somvar subah 9 baje alarm")?.repeatMask == 0b1000011)
    check("a single weekday is not a range", at("somvar subah 7 baje alarm")?.repeatMask == 0)
    check("12 guna 5", say("12 guna 5")?.endsWith("= 60") == true)
    check("20 percent of 500", say("20 percent of 500")?.endsWith("= 100") == true)
    check("sqrt of 144", say("sqrt of 144")?.endsWith("= 12") == true)
    check("2 power 10", say("2 power 10")?.endsWith("= 1024") == true)
    check("hindi words sum", say("ek sau bees jama paanch")?.endsWith("= 125") == true)
    check("hindi words times do", say("paanch sau guna do")?.endsWith("= 1000") == true)
    check("hazaar plus sau", say("do hazaar plus paanch sau")?.endsWith("= 2500") == true)
    check("lakh divided", say("2 lakh divided by 4")?.endsWith("= 50000") == true)
    check("filler do stays filler", say("5 plus 3 bata do")?.endsWith("= 8") == true)
    check("mein se percent", say("100 mein se 20 percent")?.endsWith("= 20") == true)
    check("mein se percent kam", say("200 mein se 25 percent kam")?.endsWith("= 150") == true)
    check("plain chat is not a sum", say("ek aur baar bolo") == null)
    check("bmi labelled", bmiSay("bmi 70 kg 175 cm")?.startsWith("BMI 22.9") == true)
    check("bmi weight height words", bmiSay("bmi weight 80 height 180")?.startsWith("BMI 24.7") == true)
    check("bmi meters", bmiSay("bmi 65 kg 1.7 meter")?.startsWith("BMI 22.5") == true)
    check("bmi kg then bare height", bmiSay("bmi 80 kg 180")?.startsWith("BMI 24.7") == true)
    check("bmi two bare numbers", bmiSay("bmi 70 175")?.startsWith("BMI 22.9") == true)
    check("bmi unusable input still guides", bmiSay("bmi")?.contains("aise bolo") == true)
    check("kal kaun sa din hoga", clockSay("kal kaun sa din hoga")?.contains("Shanivar, 5 December 2026 hoga") == true)
    check("parso tareekh", clockSay("parso kya tareekh hai")?.contains("Ravivar, 6 December 2026") == true)
    check("kal kya din tha", clockSay("kal kya din tha")?.contains("Guruvar, 3 December 2026 tha") == true)
    check("aaj still today", clockSay("aaj kya tareekh hai")?.startsWith("Aaj Shukravar, 4 December") == true)
    check("kharcha 200 chai is saved", kind("kharcha 200 chai") == "kharcha")
    check("spent 500 on groceries", kind("spent 500 on groceries") == "kharcha")
    check("kharcha kitna hua is a question", kind("kharcha kitna hua") == null)
    check("task report kal is saved", kind("task report kal") == "task")
    check("task dikhao is NOT saved as a task", kind("task dikhao") == null)
    check("kaam batao is NOT saved as a task", kind("kaam batao") == null)
    check("todo list is NOT saved", kind("todo list") == null)
    check("task kya hai is NOT saved", kind("task kya hai") == null)
    check("note/diary: 'dikhao' asks to see", sees("dikhao"))
    check("note/diary: 'padho' asks to see", sees("padho"))
    check("note/diary: 'kya hai' asks to see", sees("kya hai"))
    check("note: real sentence is a new entry", !sees("kal doctor ko call karna"))
    check("diary: real sentence is a new entry", !sees("aaj bahut accha din tha"))
    check("note: long sentence starting with kya is an entry", !sees("kya karna hai kal subah"))
    check("EMI text", OMath.emi(500000.0, 9.0, 60).contains("10,379.18"))
    check("OMath.eval precedence", OMath.eval("2+3*4") == 14.0)
    check("OMath.eval div by zero is refused", try { OMath.eval("1/0"); false } catch (e: OMath.Bad) { true })

    // v5.12: own-voice text preparation and voice list
    check("voice: 1500 rupees (Hindi)", SpeechPrep.forVoice("\u20B91,500 बचे", true) == "एक हज़ार पाँच सौ रुपये बचे")
    check("voice: 1500 rupees (English)", SpeechPrep.forVoice("Rs 1,500 left", false) == "one thousand five hundred rupees left")
    check("voice: lakh", SpeechPrep.englishWords(100000) == "one lakh" && SpeechPrep.hindiWords(125000) == "एक लाख पच्चीस हज़ार")
    check("voice: chunks stay short", SpeechPrep.chunks("नमस्ते बॉस, " + "बहुत ".repeat(40) + "।", 60).all { it.length <= 60 })
    check("voice: four Hindi voices 31-34", KokoroVoices.HI.map { it.sid } == listOf(31, 32, 33, 34))
    check("voice: persona default", KokoroVoices.resolve("", "jarvis", false).id == "bm_george" && KokoroVoices.resolve("hm_psi", "", true).id == "hm_psi")

    if (failed > 0) { println("Offline selftest: $failed FAILED"); System.exit(1) }
    println("Offline selftest: all passed")
}
