# Offline mode (v3.2): bina internet ke kya chalta hai

Android app ab pehle khud sochta hai (`OfflineBrain.kt`, plain code, AI nahi), phir server, aur server na mile to offline fallback.
Order: 1) phone akela kar sakta ho to wahi karo 2) server 3) net nahi / server nahi mila: fallback.

## Bina net ke chalne wale kaam (voice aur likhna dono)
| Kaam | Kaise bolo | Note |
|---|---|---|
| Alarm | "subah 6 baje alarm laga do", "roz raat 10 baje alarm", "somvar se shukravar subah 7 baje alarm", "5 baje utha dena" | Phone ke Clock app mein, repeat din ke saath |
| Timer / reminder | "10 minute ka timer", "dedh ghante baad chai ka reminder" | Net ke saath reminder server par jaata hai (phone restart par bhi bajta hai) |
| Torch, volume, vibrate | "torch jalao", "volume 50", "phone vibrate karo" | |
| Gaana | "gaana pause karo", "agla gaana", "pichla", "gaana chalao" | Music key, jo player chal raha ho |
| WiFi / Bluetooth / Location / Hotspot | "wifi band karo" | Android 10+ seedha on/off nahi karne deta: settings page khulta hai |
| Call / SMS | "Rahul ko call karo", "Mummy ko sms bhejo ki ghar aa raha hoon" | Dialer / message app bhara hua khulta hai, bhejna aap dabate ho. Contacts permission chahiye (Settings > Offline: naam se call / SMS) |
| App, rasta, meri location | "youtube kholo", "station ka rasta", "main kahan hoon" | |
| Time, date, battery | "kitne baje hain", "aaj kya tareekh hai", "kal kaun sa din hoga", "parso kya tareekh hai" | |
| Calculator, unit, EMI / SIP / GST / BMI | "12 guna 5", "ek sau bees jama paanch", "100 mein se 20 percent", "sqrt of 144", "5 km in mile", "EMI 5 lakh 9 percent 5 saal" | |
| Likhna (net aate hi save) | "kharcha 200 chai", "task report kal", "note ...", "diary ...", "2 glass paani", "weight 73.5", "paani habit ho gaya" | Phone mein queue hoti hai, net aate hi apne-aap server par jaati hai |
| Padhna | "mere tasks dikhao", "aaj ka plan", "kharcha kitna hua" | Aakhri sync ki copy; phone unlock hona chahiye |
| Meeting mode | Meeting record karo | Net na ho to likha hua text rakh liya jaata hai, net aate hi summary notification mein aati hai |

Net chahiye: AI jawab, mail, portfolio, search, WhatsApp, Live voice, YouTube, bill photo.

## Offline bolna (mic)
Mic button net na hone par phone ka offline speech recogniser maangta hai. Phone mein pack hona chahiye:
Settings > Google > Voice (ya "Offline speech recognition") > Hindi (India) aur English (India) download karo. Pack na ho to mic error batata hai; likhna hamesha chalta hai.
Awaaz: server ki Gemini voice net par; net nahi to phone ki apni Hindi female voice (Speaker.kt pehle se fallback karta hai).
Wake word ("Hey Kira") pehle se phone par hi chalta hai, net nahi chahiye.

## Server ka hissa
- `POST /app/offline/sync` (`src/app/offline.ts`): max 50 entry ek baar mein. Har entry apni id ke saath aati hai; id pehle `offline_seen` table mein claim hoti hai, isliye retry par double save nahi hota. Server dikkat par claim wapas chhod di jaati hai (retry chalega); samajh na aaye to refusal final.
- Entry apne asli time ke saath chalti hai: raat 11:50 par bola "task ... kal" to "kal" us din ke agle din ka hai, sync ke din ka nahi. 30 din se purani entry nahi li jaati.
- Lock phone par likhi entry par wahi limit jo lock phone par chat ki hai (kharcha, task, habit, note, idea, diary).
- Naya table: `offline_seen` (`npm run db:remote` dobara chalao). Cron 40 din purani ids saaf karta hai.
- Tests: `test/offline.test.ts` (5 test, asli schema.sql par).

## Android ke naye / badle hue files
`OfflineBrain.kt`, `OfflineTime.kt`, `OfflineText.kt`, `OfflineMath.kt`, `OfflineStore.kt` (queue, cache, contacts, ruki hui meeting), `NetWatch.kt` (net wapas aate hi sync, app band ho tab bhi),
`PhoneActions.kt` (media key, settings pages, repeat alarm), `MainActivity.kt` (offline-first flow, OFFLINE badge, offline mic, settings entries), `Speaker.kt`, `MicService.kt`, `AndroidManifest.xml` (READ_CONTACTS, ACCESS_NETWORK_STATE, NetReceiver).

## Kya check hua aur kya NAHI (seedhi baat)
- Hua: Kotlin ka asli compile (`scripts/android-check.sh`, 0 error), offline brain ka JVM selftest (`scripts/offline-selftest.kt`: number words, alarm/timer samay, calculator), server ke 200 test aur `npm run typecheck` (sab pass).
- Is jaanch mein ek asli bug mila aur theek hua: "teen" ko 10 padha ja raha tha.
- NAHI hua: Gradle build, phone par chalna (alarm/torch/call/SMS/mic/contacts permission), aur asli Context wale routes ka test. Pehle build mein chhoti galtiyan ho sakti hain: Gradle ya `adb logcat` ka error bhejo.
