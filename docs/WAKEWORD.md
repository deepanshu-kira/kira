# "Hey Kira" wake word (apni awaaz se, bina Picovoice ke)

Picovoice ka account ab zaroori nahi. Wake word ab **phone ke andar hi, aapki apni awaaz se** train hota hai. Kuch cloud ya key nahi chahiye.

## Kaise kaam karta hai
- Aap 4 phrase 5-5 baar bolte ho: **Hey Kira, Hello Kira, Kira, Suno Kira**, phir 6 normal vaakya (taaki galti se na jaage).
- Har recording ka MFCC "fingerprint" ban jaata hai. Sunte waqt jo bhi bolne ka tukda aata hai use DTW se in templates se milaya jaata hai (`WakeDsp.kt`).
- Threshold khud set hota hai: aapki apni awaaz kitni milti hai aur normal baat kitni alag hai, uske beech.
- Model sirf phone ki `files/wake_model.txt` mein rehta hai, server par kuch nahi jaata.

## Setup (app mein)
1. App kholo, mic aur location ki permission do.
2. **Settings > Wake word sikhao** > shaant jagah, normal awaaz, beep ke baad bolo (~2 minute).
3. **Settings > App apne-aap khule (Display over other apps)**: ye permission do, tab "Hey Kira" bolne par app khud khulti aur sunti hai. Bina iske sirf notification aata hai ("Haan Boss? Tap karke bolo").
4. **Settings > Wake word chalu karo**. Notification mein Pause / Sleep buttons hain.

## Tuning
- Bahut galat jaagna: Settings > Wake word sensitivity > Strict. Jaagti nahi: Easy ya Bahut easy.
- Mahaul alag ho (gaadi, bheed) to dobara sikhao.
- Ye aapki awaaz ke liye bana hai; doosre log kam trigger karenge, par kabhi-kabhi galat jaagna ho sakta hai. Picovoice jaisa commercial model nahi hai.

## Dhyan (sach-sach)
- Ye asli phone par nahi chalaya gaya. Sandbox mein sirf banawati (synthetic) awaazon par DSP check hua (training, matching, streaming, save/load, 0 galat accept). Asli accuracy aapki awaaz aur phone par hi pata chalegi.
- Mic hamesha khula rehta hai (foreground service) aur CPU jaagta rehta hai, isliye battery lagti hai.
- Jab app khud mic use karti hai (Mic button, Live, Meeting), wake listener mic chhod deta hai aur baad mein wapas le leta hai.
- Phone restart ke baad wake word dobara Settings se chalu karna padega (Android boot par mic service shuru karne nahi deta).
- Purana Picovoice raasta (`src/wake/`, `.ppn` file) abhi bhi code mein hai, par trained model hone par wahi pehle chalta hai.
