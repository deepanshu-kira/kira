# Jo bacha hai (seedhi list)

## Sirf aap kar sakte ho
1. **Deploy + smoke test:** `npm install`, `npm test`, `npm run db:remote`, `npx wrangler deploy`, `npm run smoke -- <url>`. Live Worker abhi purana page dikha raha hai.
2. **Asli accounts par verify:** README ke verify steps (Phase 4 se 11). Jo error aaye (`npx wrangler tail`, `adb logcat`, Gradle build output) mujhe bhejo.
3. **Android build:** `docs/ANDROID.md`. Ye code kabhi compile nahi hua; chhoti galtiyan nikal sakti hain.
4. **Firebase push (optional):** `docs/ANDROID.md`.
5. **Wake word (optional):** `docs/WAKEWORD.md` (Picovoice account + "Hey Kira" training + AccessKey).
6. **Holiday list 2027:** NSE ki official list aane par `/holiday add ...`.
7. **Smart-home:** pehle batao ghar mein kaunse devices hain (type, company).

## Jo maine jaan-bujhkar nahi banaya
- YouTube video upload (Worker badi file nahi sambhal sakta).
- Gemini TTS toggle, Live camera/video, Live mein Google Search, camera se seedha photo (gallery picker hai).
- Skills/automations mein likhne wale (L2/L3) kaam.

## Jo yahan check nahi ho saka
- Hono ke HTTP routes (sandbox mein Hono nahi), Android compile, asli Gemini Live protocol, Firebase push, Google write scopes, `_headers` ka security policy. Inka koi bhi "pass" maine nahi bola.
