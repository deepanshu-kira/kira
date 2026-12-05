# v5.9: KIRA ki awaaz chuno (Hindi aur English alag), save aur lock

## App me kahan
Settings > **Voice** tab > **KIRA ki awaaz: Hindi** aur **KIRA ki awaaz: English**.
Har ek me pehle kism chuno, phir awaaz sunkar chuno:

| Kism | Kya hai | Internet |
|---|---|---|
| Auto | Pehle jaisa: KIRA khud sabse behtar chunti hai | jaisa pehle |
| KIRA ki apni awaaz | Phone me rakha offline model (sherpa-onnx pack, `docs/OWN_VOICE.md`) | nahi chahiye |
| Gemini awaazein (30) | Server se, Hindi aur English dono | chahiye |
| Chirp 3 HD awaazein (30) | Google Cloud TTS, server se | chahiye |
| Phone ki awaazein | Phone ke installed offline voices (Hindi aur English alag list) | nahi chahiye |

- **Tap = sunna + save.** Awaaz tabhi save hoti hai jab uska sample sach me baj gaya (key na ho ya limit ho to save nahi hoti, wajah toast me aati hai).
- **Lock** (picker ke andar ka button, ya Settings > Voice lock): chuni hui awaaz hi bolegi. Na ban paye to KIRA chup rahegi (text dikhega), doosri awaaz nahi bolegi.
- Jis bhasha ki awaaz "Auto" hai, wo pehle jaisa chalti hai.
- Har sentence apni bhasha (Devanagari = Hindi, baaki = English) ki chuni awaaz me bolta hai.

## Chirp 3 HD chalu karna (free)
1. Google Cloud me project banao, **Cloud Text-to-Speech API** enable karo, billing enable karo (card chahiye).
2. API key banao (restriction: sirf Cloud Text-to-Speech API).
3. `npx wrangler secret put GOOGLE_TTS_KEY`
4. `npx wrangler deploy`

Mahine ke 10 lakh character free hain (Google ki pricing page). KIRA khud 9 lakh par ruk jaati hai (`CHIRP_MONTHLY_CAP`, wrangler vars me badal sakte ho), uske baad Chirp awaaz nahi banti aur kuch charge nahi lagta.
`GET /app/voices` batata hai kaun sa engine ready hai aur is mahine kitna free bacha.

## Dhyan dene wali baatein
- Gemini aur Chirp ke 30 naam same hain. Hindi/English dono me bolte hain; Hinglish ka uchcharan test karke dekho.
- Server awaaz me har sunna (sample bhi) quota use karta hai (Gemini: roz ki `TTS_DAILY_CAP`).
- Hindi awaaz "KIRA ki apni" ya "Phone" ho to fixed offline jawab (server recordings) nahi bajte, taaki chuni awaaz hi bole.
- "KIRA ki apni awaaz" me ek hi model pack ek waqt me rehta hai. Agar wo sirf Hindi (Devanagari) model hai to English sentence phone ki awaaz bolti hai, aur sample ka toast ye batata hai.
- Live (seedhi baat-cheet) mode ki awaaz alag hai, ye picker usme lagu nahi hota.
- Saved copies ab chuni hui awaaz ke hisaab se bante hain, to awaaz badalne par purani awaaz dobara nahi bajti.

## Code
- Server: `src/app/tts.ts` (`VOICE_CATALOG`, `parsePick`, Chirp), `src/app/routes.ts` (`/tts` ab `engine`, `voice`, `lang` leta hai; naya `GET /voices`).
- Android: `Store.kt` (`voiceHi`, `voiceEn`), `Speaker.kt` (sentence-wise routing, `previewPick`), `VoiceCatalog.kt`, `MainActivity.kt` (picker).
- Tests: `test/v5_9.test.ts`.
