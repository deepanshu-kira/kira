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

## v5.9.1: music ya alarm bajte waqt
- **Atakna band:** pehle tez music/alarm shuru hone par sunne wala hissa "bolna chal raha hai" mein atak jaata tha (aur memory badhti thi). Ab lagataar shor ko kuch second baad "kamre ka shor" maan liya jaata hai, shor wale mahaul mein awaaz sirf 6 dB upar chahiye, aur match thoda dheela (x1.15) hota hai. Jahan phone mein echo canceller hota hai, wo apna music/alarm mic se hata deta hai.
- **Music apne-aap ruke:** "Hey Kira" sunte hi chalta gaana ruk jaata hai (taaki KIRA tumhe sun sake) aur kaam ke baad wapas chalta hai. Agar tumne khud "gaana band karo" bola, to KIRA use dobara nahi chalati.
- **Voice commands:** "music on / off", "gaana chalu / band karo", "agla / pichla gaana". "play kishore kumar songs" jaisa naam wala command server ko jaata hai.
- **Alarm / timer band:** "alarm band karo", "timer off", "snooze", ya bajte waqt sirf "band karo" / "stop". KIRA clock app ke notification ka apna Dismiss / Snooze button dabati hai. Iske liye **Settings > Notification access > KIRA ON** chahiye (WhatsApp wala wahi). Sirf bajta hua alarm chhua jaata hai, aane wale alarm ka notification nahi.
- **Sach:** bahut tez alarm ke upar "Hey Kira" kabhi-kabhi nahi pakda jayega: phone ke paas aur thoda zor se bolo. Kotlin yahan compile ya asli phone par nahi chalaya gaya; sirf static check hua. Alag-alag clock apps (Google, Samsung, Realme) ke button naam alag ho sakte hain.

## v5.9.2: bina bole jaagna (false wake) kam kiya
- **Sakht match:** nazdeeki template ke saath ek doosri alag recording bhi qareeb honi chahiye (1.3x ke andar). Khaansi, click ya TV ka ek shabd aksar sirf ek template ke paas aata hai.
- **Saaf awaaz:** wake word kamre ke shor se kam se kam 10 dB upar hona chahiye. Dheemi, shor jaisi awaazein ignore hoti hain.
- **Pichla "Easy" default hata diya:** training ke baad app apne-aap "Easy" (1.25) kar deti thi, isliye wo khud jaag jaati thi. Ab Normal rehta hai, aur ek baar purani Easy setting Normal par wapas aa jaati hai. Chaho to Settings > sensitivity mein Strict chuno.
- v5.9.1 ka "shor mein dheela match (x1.15)" hata diya, wo bhi galat jaagne ki wajah ban sakta tha. Dono baar 5 second ka gap hai.
- Agar ab bhi galat jaage, sensitivity Strict karo ya "Wake word sikhao" dobara shaant jagah par karo (normal baat wale 4 vaakya bhi dhyan se bolo).

## v5.9.3: mic ka ek saath on/off hona (race) theek kiya
- **Bekaar "resume":** app kai jagah `MicService.resumeMic()` bulati thi, tab bhi jab wake listener pehle se sun raha tha. Usse mic bina wajah band-chalu hota tha. Ab resume sirf tab chalta hai jab listener sach mein ruka ho, aur wo 0.8 second ruk kar mic wapas leta hai (speech recogniser abhi chhod raha hota hai).
- **Pehle chhodo, phir bolo:** `pauseMic` ab (max 0.25 s) ruk kar dekhta hai ki listener ne mic sach mein chhoda ya nahi, tab recogniser chalta hai. Pehle dono ek saath mic maangte the.
- **App pehle se khuli ho:** wake word par app ko sirf `onNewIntent` milta tha, `onResume` nahi, isliye sunna shuru hi nahi hota tha aur mic 30 second band rehta tha. Ab `handleAsked()` dono jagah chalta hai, aur dusra wake chalte hue sunne ko restart nahi karta.
- **Screen ki halki pause/resume:** wake se app khulte waqt (lock screen, overlay) onPause turant sunna band kar deta tha. Ab 0.7 second tak app wapas na aaye tabhi band hota hai.
- **KIRA khud bol rahi ho:** tab wake listener mic chhod deta hai (aur 0.6 s baad lauta hai), taaki wo apni hi awaaz mein "Kira" na sun le.
- **Sensitivity badalne par service restart nahi:** listener ise live padhta hai.
- **Chhoti leaks:** har restart par purana wake lock chhootta nahi tha (battery), aur har wake par ToneGenerator release nahi hota tha. Dono theek. Bina overlay permission ke mic sirf 10 second band rehta hai (pehle 30).
- Kotlin yahan compile ya asli phone par nahi chalaya; sirf static check hua.

## v5.9.4: voice / mic / wake code ka audit aur optimise
- **Wake match ab alag thread par:** MFCC + DTW pehle mic padhne wale thread par chalta tha, to match ke dauran mic padhna ruk jaata tha. Ab alag worker thread hai (max 2 segment wait karte hain), aur mic thread ko audio priority mili.
- **DTW tez:** jab match ki lagat limit se upar chali jaaye to wahin ruk jaata hai (non-match par zyada kaam bachta hai). Python port se 300 random cases par check kiya: natija bilkul wahi, galat 0.
- **Mic dead hone par wapsi:** audio server restart hone par mic hamesha ke liye fail ho jaata tha aur wake chupchap band rehta tha. Ab ~3 second baad service naya listener shuru karti hai (30 second mein ek baar se zyada nahi).
- **Service crash:** Android 12+ background se mic service start nahi hone deta (jaise system service restart kare). Pehle app crash hoti thi, ab chupchap band hoti hai.
- **Live voice:** busy ya refused mic par crash hota tha, ab saaf message ke saath band hota hai. Mic fail hone par loop full speed nahi ghoomta, 3 second baad band. Echo canceller release hota hai, thread daemon hai.
- **Meeting mode:** error par har 0.3 second mein recogniser restart hota tha (battery aur beep). Ab har error par zyada intezaar (max 4 s) aur 25 lagataar error ke baad ruk jaata hai. "Kisi ne nahi bola" normal hai, wo gina nahi jaata.
- Kotlin yahan compile ya asli phone par nahi chalaya; sirf static check aur DTW ka Python port.
