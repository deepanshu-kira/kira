# v5.16.1 (sabse upar): Shorts idea-driven + Jobs resume profile
- Naya DB: `npm run db:remote` (tables `short_ideas`, `job_profile`), phir `npx wrangler deploy`.
- Naya secret koi nahi. `JOB_SEARCH_PROFILE` ab optional.
- Abhi tak asli Gemini/edge-tts/YouTube/Gmail ke saath nahi chala (sandbox mein network nahi tha): pehle `/short test` aur Jobs "Run workflow" chala ke dekho.

# v5.16 (sabse upar): Shorts + Jobs KIRA ke andar
Poori detail `docs/SHORTS.md` aur `docs/JOBS.md`. Naye secrets: GitHub mein `KIRA_URL`, `INGEST_KEY`, `JOB_SEARCH_PROFILE`; Worker mein `INGEST_KEY` (aur optional `GITHUB_TOKEN`, `GITHUB_REPO`). Deploy se pehle `npm run db:remote` (naye tables `shorts`, `jobs`).
Abhi bacha: Shorts ka asli dry-run GitHub par, job sites ka GitHub IP par chalna (LinkedIn/Naukri kabhi block karte hain), Gmail se company-reply ka asli account par verify.

# v5.0 (sabse upar)
Poori detail `docs/V5.md` me. Bhejna (mail/SMS/call/WhatsApp), chat me approval card, Autopilot (default OFF), Settings app me, SETUP_KEY se pairing, persona Live voice, Android streaming: ho gaya.
Sirf aap kar sakte ho: deploy, naya Android build, Settings me SMS/Call permission + Accessibility ON, "Google jodo" dobara, `scripts/android-check.sh` (yahan kotlinc nahi tha, to Kotlin compile-check nahi hua).

# Jo bacha hai (seedhi list)

## Sirf aap kar sakte ho
1. **Deploy (is baar schema bhi):** `npm install`, `npm test`, `npm run db:remote`, `npx wrangler deploy`, `npm run smoke -- <url>`. Naya schema: `note_pins` table (v2.8).
2. **v2.8 ka verify:** README ke "v2.8" ke steps (note pin/edit, reminder edit, naye "Hatao" buttons, Android se bill photo + Live voice).
2b. **Phase 15 ka verify:** `docs/LIFE.md` ya README ke "v2.6" ke steps (`/say`, `/pomo 10`, `/before`, `/idea`, dashboard bill photo).
3. **Live voice check:** ~55 naye tools ki wajah se declaration lambi hai. Na chale to `wrangler.jsonc` vars mein `"LIVE_TOOLSET": "core"` daalo.
4. **Asli accounts par verify:** README ke verify steps (Phase 4 se 11). Jo error aaye (`npx wrangler tail`, `adb logcat`, Gradle build output) mujhe bhejo.
5. **Android build:** `docs/ANDROID.md`. Kotlin source ka compile-check `scripts/android-check.sh` se ho chuka hai (0 error), par Gradle build aur phone par chalna nahi hua; chhoti galtiyan nikal sakti hain.
6. **Firebase push (optional):** `docs/ANDROID.md`.
7. **Wake word (optional):** `docs/WAKEWORD.md` (app ke Settings mein apni awaaz se "Hey Kira" sikhao, Picovoice ki zaroorat nahi).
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
- Android ka Gradle build aur phone par chalna (Kotlin compile-check ho chuka hai, `scripts/android-check.sh`).
- Asli Cloudflare (D1, cron), Telegram, Gemini (bill padhna, Live), Firebase push, Google write scopes, `_headers` ka security policy, Android compile, mic (SpeechRecognition). Inka koi bhi "pass" maine nahi bola.
- Jo check hua: 201 test (asli schema.sql aur asli Hono routes), `npm run typecheck` clean, dashboard asli Chromium mein mocked server ke saath, Android Kotlin ka compile-check (`scripts/android-check.sh`).

# v3.1 Fitness
- Fitness app ab `/fitness/` par aur KIRA se juda (`docs/FITNESS.md`). Yahan check nahi hua: asli Cloudflare, Telegram, phone browser, Android app. Delete/edit entries sirf fitness app me hota hai (KIRA ke paas delete tool nahi, jaan-bujhkar).

# v3.2 Offline mode
Poori list `docs/OFFLINE.md` mein. Ho gaya: offline alarm/timer/torch/volume/gaana/call/SMS/maps/location/maths/likhna/padhna, net aate hi sync (dedupe ke saath), offline meeting, offline mic.

## Sirf aap kar sakte ho (offline)
1. `npm run db:remote` (naya `offline_seen` table), `npm install && npm test`, `npx wrangler deploy`.
2. Android build (`docs/ANDROID.md`): v3.2 ka Kotlin ab compile ho chuka hai (0 error) aur offline selftest pass hai; Gradle build aur phone par chalna abhi aapko dekhna hai. Error aaye to bhejo.
3. Phone mein offline Hindi/English speech pack download karo (OFFLINE.md). App mein Settings > "Offline: naam se call / SMS" se Contacts permission do.
4. Airplane mode mein try karo: "kharcha 50 chai", "2 glass paani", "10 minute ka timer", phir net on karke dekho entry save hui.

## Abhi baaki / jaan-bujhkar nahi
- WiFi/Bluetooth/Location seedha on-off: Android 10+ app ko nahi deta (sirf settings page).
- Bina net ke AI jawab, mail, portfolio, search, WhatsApp, Live voice, YouTube, bill photo: internet chahiye.
- Offline reminder phone ke Clock alarm ke roop mein lagta hai (naam/label ke saath); server wale reminder jaisa nahi.
- Offline bolne ki quality phone ke offline speech pack par nirbhar hai; Hinglish mein kabhi galat sunega.
- Pomodoro offline nahi; delete/edit entries offline nahi (sirf jodna).
- Offline cache sirf tasks, habits, kharcha summary, birthdays, reminders ka hai; mail/portfolio ka nahi (privacy ke liye).
- Fitness (water/weight) ke alawa baaki fitness logging offline nahi.
- Offline brain ka selftest ab chalta hai (`scripts/android-check.sh`). Phone par asli chalna Gradle build ke baad dekhna hai.

# v3.3 Smart KIRA
Detail README ke "v3.3" mein. Sirf aap kar sakte ho: `npm install && npm test && npx wrangler deploy` (naya table nahi). Phir bolke dekho: "Kira, kharcha 50 chai", "kitne baje hain", "mere notes dikhao", "nifty ka outlook" -> "aur uska target?".
## Jaan-bujhkar nahi badla
- Locked phone par purane shortcuts (`/tasks`, `/plan`, `/reminders`, `/watchlist`, `/fit`, `/workout`, `/meals`) abhi bhi bina unlock chalte hain (sirf REAL portfolio/PnL/scalp rukte hain). Wake word ka kaam isi par tika hai, isliye maine unhe nahi chheda; chaho to `LOCK_PRIVATE` mein `tasks|plan` jod do.
- Android offline brain (Kotlin) is round mein nahi badla: yahan kotlinc nahi tha, compile-check chala nahi sakta tha.


## After v4.3 (eval + persona + feedback + summaries + quota meter)
- Word-by-word streaming of the final answer text (progress streaming is done; needs partial-JSON parsing of `say`).
- Richer daily briefing card on the dashboard.
- PDF document brain (PDF -> chunks -> vectors -> ask).
- Three-AI (Friday / Jarvis / Edith) selector in the Android app, sending the same `X-Kira-Persona` header.
- Persona-specific server voice (TTS) - today only the browser voice changes per persona.
- Smart-home for one brand.
- Eval: LLM-as-judge for open answers, multi-turn cases, include `feedback` in backup/restore.


# v3.11 (v4.9) - kya hua
- Word-by-word jawab (dashboard Chat; Gemini stream, `delta`/`reset` events, final event hamesha poora jawab). Prompt mein `tool` pehle aata hai.
- Home card par "Subah ka brief dekho" button (dabane par hi banta hai).
- Documents: word-beginning search + meaning se re-rank (1 Workers AI call, kuch store nahi hota; vector index jaan-bujhkar nahi). `/docs`, `/docs find|ask|add|del`.
- Feedback ab backup/restore mein. Eval: `--judge`, multi-turn cases (`evals/cases/multi_turn.json`), `/app/eval/judge`.
- Android Settings > "AI chuno" (Friday/Jarvis/Edith, `X-Kira-Persona`). Android abhi compile-check nahi hua (kotlinc nahi tha).
## Sirf aap kar sakte ho
1. `npm install && npm test && npm run typecheck`, phir `npm run deploy` (naya table nahi). Dashboard ek baar refresh.
2. Chat mein bolkar dekho: jawab akshar-akshar aata hai? Na aaye to bhi final jawab aana chahiye.
3. Android Gradle build + Settings > AI chuno. Telegram `/docs`.
4. `npm run eval -- --limit 10` baseline; phir `--judge` ke saath.
## Abhi baaki
- Smart-home: ghar ke device ka brand batao.
- Android par word-by-word (app abhi /chat use karta hai), Persona-wise server voice, Telegram par streaming.
