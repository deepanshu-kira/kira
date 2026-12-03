# Jo bacha hai (seedhi list)

## Sirf aap kar sakte ho
1. **Deploy (is baar schema bhi):** `npm install`, `npm test`, `npm run db:remote`, `npx wrangler deploy`, `npm run smoke -- <url>`. Naya schema: `note_pins` table (v2.8).
2. **v2.8 ka verify:** README ke "v2.8" ke steps (note pin/edit, reminder edit, naye "Hatao" buttons, Android se bill photo + Live voice).
2b. **Phase 15 ka verify:** `docs/LIFE.md` ya README ke "v2.6" ke steps (`/say`, `/pomo 10`, `/before`, `/idea`, dashboard bill photo).
3. **Live voice check:** ~55 naye tools ki wajah se declaration lambi hai. Na chale to `wrangler.jsonc` vars mein `"LIVE_TOOLSET": "core"` daalo.
4. **Asli accounts par verify:** README ke verify steps (Phase 4 se 11). Jo error aaye (`npx wrangler tail`, `adb logcat`, Gradle build output) mujhe bhejo.
5. **Android build:** `docs/ANDROID.md`. Ye code kabhi compile nahi hua; chhoti galtiyan nikal sakti hain.
6. **Firebase push (optional):** `docs/ANDROID.md`.
7. **Wake word (optional):** `docs/WAKEWORD.md` (Picovoice account + "Hey Kira" training + AccessKey).
8. **Holiday list 2027:** NSE ki official list aane par `/holiday add ...`.
9. **Smart-home:** pehle batao ghar mein kaunse devices hain (type, company).

## v2.8 mein ho gaya
- Notes pin/edit, din-pehle reminder edit, dashboard par kharcha/diary/udhaar/logon ka delete, Live voice se bill (Android Share -> draft -> "bill save karo").

## v2.7 mein ho gaya
- Bill photo: kai items alag-alag (editable rows, jod vs total, "Alag-alag save"). Mahine-dar kharcha tulna (`/trend`, dashboard chart) pehle se tha.

## Phase 12 mein ho gaya
- YouTube video / Short upload, purani video ka title/caption/tags badalna, video list, camera se seedha photo, naye YouTube skills, WhatsApp reader fix, naye popup.

## Phase 13 + 14 + 15 mein ho gaya
- Personal organizer: tasks, habits, diary, kharcha, udhaar, birthday, lists, links, goals, metrics, repeat reminders (daily/weekly/monthly/weekdays/weekends/monthly last), flashcards, /plan.
- Dashboard Life tab: dekhna + jodna, kharcha chart, weekly habit report.
- Phase 15: "N din pehle" reminders, birthday ka ek din pehle ping, notes/idea box, Pomodoro, bolke likhna (Telegram `/say`, dashboard mic, Live voice), smart salah, bill photo se kharcha (draft). `docs/LIFE.md`.

## Abhi baaki (banana chahein to)
- Pomodoro ka **exact-minute ping** (cron 5 minute ka hai, to 0-5 min late; ye free-plan ki seema hai, code se nahi badalti).
- Baaki jo bhi aap batao. Pehle wali "main bana sakta hoon" list poori ho gayi.

## Jo maine jaan-bujhkar nahi banaya
- Live camera/video aur Live mein Google Search (asli Live protocol yahan check nahi ho sakta; Search paid ho sakta hai).
- Skills/automations mein likhne wale (L2/L3) kaam.
- Paise bhejna, UPI, Stockky mein order ya arm/disarm, mail/web ke text ka hukm maanna (AGENTS.md ke rules ke khilaf).

## Jo yahan check nahi ho saka
- Android ka naya bill-Share code (compile nahi hua, wo bhi "kabhi compile nahi hua" wale hisse mein hai).
- Asli Cloudflare (D1, cron), Telegram, Gemini (bill padhna, Live), Firebase push, Google write scopes, `_headers` ka security policy, Android compile, mic (SpeechRecognition). Inka koi bhi "pass" maine nahi bola.
- Jo check hua: 165 test (asli schema.sql aur asli Hono routes), typecheck, dashboard Life tab (bill items, pin/edit, delete ke saath) asli Chromium mein mocked server ke saath. Typecheck is baar nahi chala (types package offline install nahi hua), aap `npm run typecheck` chalana.
