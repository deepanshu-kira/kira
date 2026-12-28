> **v5.26.0:** Short render crash theek (tasveer chhoti + naye browser mein dobara try). Analytics roz 9 AM aur 9 PM IST, report Telegram + dashboard par. Shorts tab ke sections, Instagram mein naya **Reels** section. Deploy: `npx wrangler deploy`; `shorts/` GitHub par push karo.

> **Audit fixes:** cron ka ek chhota step fail ho to reminders ab nahi rukte; Shorts workflow ko dobara chalane (Re-run) par queue cache ab save hota hai; `hono` security update. **Karna padega:** `npm ci` phir `npx wrangler deploy`.

> **Shorts state.json fix:** git conflict se toota `shorts/data/*.json` ab apne-aap repair hota hai (dono taraf ke records bachakar) aur workflow toota file commit nahi karta. Code: `shorts/engine/safejson.py`. Zip copy karne ke baad `git checkout HEAD -- shorts/data` chalao, taaki bot ka naya record purani copy se na dabe.

> **v5.21.0 Zyada control + behtar reels:** Instagram tab mein pause/resume, posting ke din, slot skip, har caption ka footer, queued post ka caption/samay badalna, "Abhi post karo", cancel par media wapas (ya dusri media se redo), failed post retry, pool mein "Pehle ye" + topic, rule test aur record. Jobs tab mein har site ka login (cookie paste, dashboard se), "Ab kya hoga" preview, TEST run (Submit nahi), block list / skip words, stats aur follow-up reminder. Shorts mein ek hi voice model poori video mein, barabar pace aur loudness; characters ab script ke hisaab se detail wale (dadhi, mukut, pagdi, chasma, robe/coat, umar, props) aur Hindi vowels se lip-sync. Dekho `docs/V5_21.md`.

> **v5.19.0 Auto media (tumhe kuch nahi karna):** photo aur reels ab KIRA khud banati hai. GitHub Actions `Instagram auto media` roz KIRA se poochta hai "kya kam hai?", Hindi voice + music wali reels aur photo cards banata hai aur KIRA ke stock mein daal deta hai; KIRA unhe roz ke samay par post karti hai. Sirf tab chalta hai jab `/igdaily on` ho. Setup: `docs/INSTAGRAM_DAILY.md` (Auto media). GitHub secrets: `KIRA_URL`, `INGEST_KEY`, `TELEGRAM_BOT_TOKEN`, `OWNER_CHAT_ID`, `GEMINI_API_KEY`.

> **v5.18.0 Roz ka Instagram autopilot:** switch ON karo to KIRA roz **2 photo + 1 reel** apne-aap post karti hai, bina poochhe. Tum Telegram par photo/video bhejte raho (video seedha, photo ke caption mein `ig`); caption Scaleara website + media + tumhare note + YouTube Shorts reference se likhi jati hai. Commands: `/igdaily`, `/igpool`, `/igin`. Dashboard > Instagram > Roz ka auto-post. Poori guide: `docs/INSTAGRAM_DAILY.md`. Naye tables: `npm run db:remote`. Naya secret koi nahi.

> **v5.17.0 Instagram tab:** dashboard mein naya **Instagram** tab: post/Reel/Story/Carousel schedule, comments reply/hide/delete, numbers aur Monday report, tumhare rules se automatic comment-reply. Official Meta API, password KIRA ko kabhi nahi milta (login Instagram ke page par ya token paste). Setup: `docs/INSTAGRAM.md`. Naye secrets (sirf login button ke liye): `META_APP_ID`, `META_APP_SECRET`. Naye tables: `npm run db:remote`. Telegram: `/connect_instagram`.

> **v5.16.3 Shorts ka naya look (shorts/ folder, server/app badla nahi):** (1) **4 original character** code mein bane: Vee (robot host), Spark (hero), Shade (hooded villain), Pixel (detective). Har ek mein 9 emotion, 8 pose, palak jhapakna, saans aur awaaz ke saath muh hilna (`templates/characters.js`). (2) **8 animated backdrop** (city, space, storm, stage, tech, lab, vault, nature) jo script ke shabdon se apne-aap chune jaate hain (`templates/backdrops.js`, `engine/cast.py`). (3) Script likhne wala ab har scene ke liye character, emotion, pose, backdrop aur **`image_query`** (asli freely-licensed photo dhoondhne ke liye) + `art` (original AI picture) deta hai; `engine/images.py` isi se har scene ki photo laata hai (3 ek saath, pehle 12 results mein se badi aur sahi license wali), extra AI call nahi. Photo na mile to animated backdrop dikhta hai. (4) Scene badalne par swipe + flash, Ken Burns zoom, vignette. Comparison scene mein Spark vs Shade. (5) **Video quality/speed:** frames seedhe ffmpeg mein jaate hain (disk par hazaaron JPEG nahi), CRF 17 + `-tune animation` + faststart, JPEG quality 95. (6) Thumbnail mein ab Spark. (7) Test fix: `test_pipeline_uses_the_queue_then_the_plan` asli `data/stories.json` padh leta tha (aaj Karna Part 2 due tha) aur fail hota tha; ab alag temp store. Naye tests: `shorts/tests/test_cast.py`. Purana `mascot.js` hata diya.

> **v5.15.0 AI engines safai (server, app badli nahi):** (1) **Cerebras hata diya** (July 2026 se free tier band, ab card chahiye) aur **Mistral hata diya** (Nov 2026 se API ke liye subscription chahiye). Ab sirf wahi AI hain jo bina card ke free chalte hain: Gemini, Cloudflare Workers AI, Groq, NVIDIA NIM, OpenRouter. (2) Model names theek kiye: Gemini reason model `gemini-3.8-flash` (3.5 Flash Google ke pricing page se hat gaya), fast `gemini-3.1-flash-lite` + spare `MODEL_FAST_ALT=gemini-3.5-flash-lite` (3.1 Flash-Lite 7 May 2027 ko band hoga); Groq ka chhota model ab `openai/gpt-oss-20b` (Llama 3.1 8B free plan se hat gaya); OpenRouter ke free models badle (`gpt-oss-120b:free` aur `llama-3.3-70b:free` ab paid hain); NVIDIA ki list se unverified model hataya. (3) OpenRouter ka "200 OK ke andar error" ab sahi se pakda jaata hai, aur NVIDIA/OpenRouter ke thinking models ko zyada `max_tokens` milte hain (khali jawab nahi aata).
> **v5.24: hafte ka free-demo lucky draw + website live reels.** Poori guide: `docs/LUCKY_DRAW.md`. **Karna padega:** website par `npm run db:draw`, `npm run secret:kira`, deploy; yahan `npx wrangler secret put SCALEARA_KEY` (wahi secret), `npx wrangler deploy`, phir Telegram par `/lucky on`. Naya schema nahi. Version 5.24.0.

> **Karna padega:** `npx wrangler secret put NVIDIA_API_KEY` aur `npx wrangler secret put OPENROUTER_API_KEY` (dono bina card), phir `npx wrangler deploy`. Purane `CEREBRAS_API_KEY` / `MISTRAL_API_KEY` secrets ki zaroorat nahi: `npx wrangler secret delete CEREBRAS_API_KEY` (ya MISTRAL). Naya schema nahi. Version 5.15.0.
> **Test nahi hua:** asli NVIDIA / OpenRouter / Gemini 3.8 par kuch nahi chalaya (stub se test hua). Model names Dec 2026 ki public free-tier list se liye gaye hain; dashboard > AI engines > Test se ek ek karke check karo.

> **v5.14.5 (Edge TTS v2 token):** Microsoft ne Sec-MS-GEC v2 zaroori kiya tha, isliye Edge dono host par 403 deta tha. Ab token `<16 hex CS64>-<64 hex SHA-256>` banta hai (rany2/edge-tts 7.3.1 `drm.py` ka port) aur `Sec-MS-GEC-Version=2-...` jaata hai. 8 vectors Python reference se byte-for-byte match. 403 par Edge 10 minute ke liye band ho jata hai (phone ki awaaz). Web search: DuckDuckGo + Bing saath, Wikipedia / news fallback, 503 retry (v5.14.4).

# KIRA v2 — Phase 0 to 4 (Worker + AI + Memory + Telegram + Google read-only + Stockky read-only + FRIDAY)

> **v5.13.0 Edge awaaz + Kokoro/apni awaaz hata di (server + Android, naya APK):** (1) Kokoro / sherpa / "KIRA ki apni awaaz" poori tarah hata di (app chhoti, build tez). Backup ab sirf phone ki awaaz. (2) **Edge TTS** naya: Hindi Swara (aurat), Madhur (mard); English Neerja, Prabhat. Free, **koi API key nahi**. Settings > KIRA ki awaaz > Edge awaazein. (3) Chirp 3 HD jaanch ke theek hai (key: `GOOGLE_TTS_KEY`). Detail: docs/EDGE_VOICE.md.
> **Karna padega:** `npx wrangler deploy` aur naya APK. **Test nahi hua:** asli Microsoft Edge server aur phone par kuch nahi chalaya (stub test hue). Edge ek anofficial raasta hai: kabhi bhi band ho sakta hai.

> **v5.11.0 YouTube update (server + dashboard, app badli nahi):** (1) YouTube quota ab Google ke naye niyam se: Pacific time par reset (lagbhag 1:30 PM IST sardi mein), search aur upload ki apni alag din ki limit (100-100), baaki kaam 10,000 units. Dashboard > YouTube mein teeno bar aur reset ka samay. (2) **AI content label** (realistic AI-made/badla hua content ka YouTube disclosure): upload form mein option, video Manage mein "AI label badlo", voice se bhi; hamesha Approve maangta hai. Privacy badalne par label ab mit-ta nahi. (3) Thumbnail 10 MB tak. (4) Analytics mein "Engaged views". (5) Subscribers "~" ke saath (API gol number deti hai). (6) Comment mein photo/GIF ho to bataati hai. Details: `docs/YOUTUBE.md` > "v5.11 mein naya".
> **Karna padega:** sirf `npx wrangler deploy` (database badla nahi). Agar Google Cloud Console > Quotas mein search abhi bhi 100 units dikhta hai to `wrangler.jsonc` > `vars` mein `"YT_QUOTA_MODE": "legacy"` daalo. Version 5.11.0.
>
> **v5.10.0 Internet ka zyada use (server, app badli nahi):** (1) Naya `web_ask`: jo cheez KIRA ko pakka nahi pata ya waqt ke saath badalti hai (dates, holiday list, rules, fees, rates, results, 2027+), wo pehle internet par dhoondhti hai, top pages padhti hai aur sources ke saath ek chhota jawab deti hai. Har specialist ke paas hai. (2) `web_learn`: zaroori public baat apni yaad mein date + source ke saath save karti hai aur 30 din baad khud dobara check karke sudhaarti hai. (3) **NSE holiday list khud**: roz subah 05:00 IST par (Nov se agle saal ki) list dhoondhti hai; kam se kam 2 sites milti-julti hon to save karke Telegram/app par batati hai; sirf andaaza ("tentative") mile to nahi lagati, poochti hai ("tentative holiday list laga do"), aur official aate hi khud badal deti hai. Tumhari `/holiday add` wali list kabhi nahi badalti. Abhi karna ho: bolo "holiday list update karo" ya `/holiday sync`. (4) Naye skills: `skill_define` (English meaning), `skill_pincode`, `skill_ifsc`. (5) Web text sirf bina-tools wale summary call mein jaata hai: mail/phone/youtube wale agent ko kabhi kachcha web text nahi milta. Details: `docs/WEB.md`.
> **Karna padega:** `npx wrangler d1 execute kira-db --remote --file=./schema.sql` (naya `web_cache` table), `npx wrangler deploy`. Optional: `npx wrangler secret put TAVILY_API_KEY` (ya `BRAVE_API_KEY`) agar DuckDuckGo block ho. Android badla nahi. Version 5.10.0.
> **Test nahi hua:** asli DuckDuckGo, NSE/broker sites, Tavily/Brave aur Gemini par kuch nahi chalaya (stub se test hua: 397 tests). Dekhna hai: Cloudflare ke IP se DuckDuckGo chalta hai ya nahi, aur nseindia.com bot ko rokta hai ya nahi.

> **v5.9.4 Voice/mic/wake audit (Android):** wake match alag thread par + tez DTW, mic dead hone par apne-aap wapsi, background se mic service start par crash nahi, Live voice busy mic par crash nahi, Meeting mode ka tez restart loop band. Naya APK build karo. Kotlin yahan compile nahi hua; details `docs/WAKEWORD.md`.

> **v5.9.3 Mic on/off ek saath hona (Android):** bekaar resume hata, mic chhodne ka intezaar, app pehle se khuli ho to bhi wake word sunna shuru, screen ki chhoti pause se sunna band nahi, KIRA bolte waqt wake mic band, sensitivity badalne par restart nahi, wake lock aur tone leak theek. Naya APK build karo. Kotlin yahan compile nahi hua; details `docs/WAKEWORD.md`.

> **v5.9.2 Galat jaagna kam (Android):** wake word ab sakht hai: do alag recordings qareeb honi chahiye, awaaz shor se 10 dB upar, "Easy" default hata diya (pehle training ke baad apne-aap Easy ho jaata tha), v5.9.1 ka dheela match hata diya. Naya APK build karo. Kotlin yahan compile nahi hua; details `docs/WAKEWORD.md`.

> **v5.9.1 Wake word + music/alarm (Android):** (1) Music ya alarm bajte waqt wake word ab atakta nahi (shor ko kamre ka shor maan leta hai, echo canceller, thoda dheela match). (2) "Hey Kira" par chalta gaana ruk jaata hai aur baad mein wapas chalta hai. (3) Voice se "music on / off", "alarm band karo", "snooze", ya bajte waqt "band karo". Alarm ke liye Settings > Notification access > KIRA ON chahiye. Naya APK build karo. **Test nahi hua:** Kotlin yahan compile nahi hua, asli phone par nahi chalaya; details `docs/WAKEWORD.md`.

> **v5.8 Free AI quota fix (server):** (1) Do naye AI engines: **Cerebras** (`CEREBRAS_API_KEY`, roz ~1M tokens free) aur **Mistral** (`MISTRAL_API_KEY`, ~1B tokens/mahina free, lekin free tier prompts par training kar sakta hai, isliye sabse neeche). Groq, Cerebras aur Mistral ek hi OpenAI-style function se chalte hain. (2) Naya order (nayi install par): Gemini, Cerebras, Cloudflare, Groq, Mistral. **Purana saved order dashboard ke "AI engines" tab mein hai, wahan se naye engines ko upar/neeche karo.** (3) Cloudflare ka model Llama 3.3 70B se **Qwen3-30B-A3B** (`@cf/qwen/qwen3-30b-a3b-fp8`): ek call ~6 guna kam neurons leti hai (free mein ~45 ki jagah ~270 calls). (4) Gemini models free-list wale kiye: `MODEL_REASON=gemini-3.5-flash`, `MODEL_FAST=gemini-3.1-flash-lite` (**AI Studio mein confirm karo**, galat ho to 404 aayega aur code dusre model par chala jayega). (5) Groq free plan ki 8K tokens/minute limit se 413 error aata hai: ab use 429 jaisa maan kar 5 minute ke liye chhod diya jata hai. `GROQ_DAILY_CAP` 800 se 40. (6) Ek message par steps kam: max 8 se 6, simple par 3. (7) `<think>...</think>` text JSON se pehle hata diya jata hai.
> **Karna padega:** `npm install`, naye secrets (`npx wrangler secret put CEREBRAS_API_KEY`, `... MISTRAL_API_KEY`), `npx wrangler deploy`. Naya schema nahi. Version 5.8.0.
> **Test nahi hua:** asli Cerebras/Mistral/Qwen3 par kuch nahi chalaya (stub se test hua: 348 tests). Cerebras par `gpt-oss-120b` free hai ya nahi aur Qwen3 ka JSON kitna sahi aata hai, ye live par pata chalega; model badalna ho to `CEREBRAS_MODEL` / `CF_CHAT_MODEL` badlo.

> **v5.9 Awaaz chuno:** Settings > Voice me ab Hindi aur English ki awaaz alag chun sakte ho (Auto, KIRA ki apni offline, Gemini 30, Chirp 3 HD 30, phone ki awaazein), sunkar save hoti hai, aur Lock ON ho to sirf wahi bolti hai. Naya optional secret `GOOGLE_TTS_KEY` (Chirp, mahine ke 10 lakh character free). Details: `docs/V5_9_VOICE_PICKER.md`. Version 5.9.0 (versionCode 24): `npx wrangler deploy` aur naya APK.

> **v5.7 Android (app badli hai, naya APK build karo):** (1) Natural server awaaz (Tez awaaz OFF) ab jawab ke saath sentence-by-sentence bolti hai: har sentence likhte hi `/tts` se aata hai aur ek ke baad ek bajta hai (agla sentence pehle se tayyar), pehle poora jawab likhne ka intezaar tha. Server awaaz 8 second mein na aaye ya daily limit ho to wo sentence phone ki apni awaaz bolti hai. (2) Server 10 second mein pehla shabd na de (tool chalne ki khabar ho to 25 second) to app stream cancel karke offline jawab deti hai. Version 5.7.0 (versionCode 16).
> **Dhyan:** server awaaz ab ek jawab mein 2-5 `/tts` call leti hai, isliye roz ki `TTS_DAILY_CAP` (300) jaldi bhar sakti hai; bharne par phone ki awaaz apne-aap chalti hai. **Kotlin yahan compile nahi hua:** pehle `scripts/android-check.sh` ya Android Studio se build karke dekho.

> **v5.7 Nateeje + tez prompt + YouTube extras:** (1) Dashboard mein naya **Nateeje** tab: briefs, automation, teammate jawab, YouTube drafts aur dashboard mein bani video/thumbnail files yahin save hoti hain (quiet hours ya chat saaf hone par bhi); chat ke jawab ke neeche archive button se bhi rakh sakte ho. Files 14 din, jawab 60 din. (2) AI ki limit/cooldown ka saaf message: chat mein aur Home/AI tab par banner (kaun sa AI kab tak band). (3) Har specialist ka prompt chhota (general ~28k se ~23k characters) aur "kitne baje hain" / "mere reminders" par ek AI call kam. (4) YouTube: comment sort (sawal/tareef/spam) + reply drafts, best posting time (apne uploads se), thumbnail CTR yaad rakhna, quota meter, naye video ke Telegram message par "SEO sudharo" button (approval ke baad hi lagta hai).
> **Karna padega:** `npx wrangler d1 execute kira-db --remote --file=./schema.sql` (naye tables), `npx wrangler deploy`. Android badla nahi. Version 5.7.0.
> **Test nahi hua:** asli Gemini/Groq/YouTube/Telegram/Cloudflare/Android par kuch nahi chalaya (stub se test hua).

> **v5.6.0 Tez jawab + YouTube polish (server + app):** chat ke dheeme hone ke 3 kaaran theek kiye.
> (1) Har AI call se pehle ~15 database reads hote the; ab sirf 2 parallel queries aur 6 second ka cache (usage/health ka likhna bhi jawab ke peeche chhupa hai).
> (2) Gemini "thinking" (jawab se pehle sochne ka waqt) ab fast model par band aur reason model par chhota hai (`GEMINI_THINKING=default` set karo to purana). Limit (429) par ab 700 ms ruk kar dobara nahi, seedha agle AI par; jo model abhi fail hua use 3 minute chhod diya jata hai; AI jawab 9 second mein shuru na kare to agle AI par.
> (3) App stream hota jawab ab Hindi/Hinglish mein bhi pehle sentence se bolna shuru kar deti hai (pehle sirf English mein; baaki mein poora jawab + uski "spoken" copy likhne ka intezaar tha).
> Aur: streamed jawab par extra "check" AI call nahi lagti, chat summary jawab ke BAAD banti hai, memory lookup 1.2 s se zyada nahi rukta, simple sawal par tool ke baad bhi fast model.
> **YouTube:** voice shortcuts bina AI call ke ("mere subscribers kitne hain", "mere videos dikhao", "comments dikhao", "mere playlists", "comments ka mood", "content plan dikhao", "channel audit karo"); channel stats mein uploads playlist aur channel ek saath maange jaate hain; Google ka token har call par dobara decrypt nahi hota; YouTube tab 45 second cache se turant khulta hai (quota bhi bachta hai) aur "Taaza karo" button + "Data kitna purana" label hai. Apna koi badlaav (title, upload, reply ...) karte hi cache saaf ho jata hai.
> **v5.6.0 (aur tez):** app ke streamed chat mein ab jawab ek hi baar likha jata hai ("spoken" ki duplicate copy nahi maangi jati), isliye kam tokens aur jawab jaldi poora. Telegram/non-stream par pehle jaisa.
> **Karna padega:** `npm install` (zaroorat nahi, naya package nahi), `npm test`, `npx wrangler deploy` (server badla hai) aur naya APK build (app badli hai: Android Studio ya gradle). Version 5.6.0 (versionCode 15).
> **Test nahi hua:** asli Gemini/Groq/YouTube/Android par kuch nahi chalaya gaya (stub se test hua: 326 tests). Gemini ke naye model ID par `thinkingBudget` accept hoga ya nahi, ye live par pata chalega; agar model use na maane (HTTP 400) to code khud bina thinking setting ke dobara bhejta hai.

> **v5.2 YouTube Pro:** dashboard ka naya YouTube tab, video analyze + SEO, thumbnail aur video maker. Setup aur seemayen: [docs/YOUTUBE.md](docs/YOUTUBE.md)
> **v5.5 YouTube Studio:** Dashboard mein ab alag **Idea Lab** tab hai (sidebar: Main > Idea Lab): niche set karo, naye ideas research karo, idea bank dekho, poora production brief lo, aur ek tap se "AI video banao" ya "AI thumbnail". YouTube tab mein **AI Video Studio** (script + har scene ki AI picture + KIRA ki awaaz + motion + captions, ek button) aur **Thumbnail studio** (AI se 3 background, apni photo, tag, style) hai. AI pictures Gemini image model se bante hain (`MODEL_IMAGE`, roz 60 tak); ye AI-picture slideshow video hai, asli AI footage nahi.

> **v5.4 YouTube Idea Lab:** roz raat 01:00 IST par KIRA tumhara channel + niche padhti hai aur YouTube search suggestions se naye Shorts/long ideas banati hai; roz subah 08:00 IST par ek idea ka poora production brief (scene prompts, voice-over, thumbnail, title, description, tags) Telegram/app par aata hai. Channel purana/inactive ho to bhi chalta hai: apni niche ek baar batao ("meri niche Hindi tech tips hai"), KIRA dusre creators ke abhi ke winning videos aur YouTube search se ideas banati hai. Bolo: "aaj ka idea", "naye ideas research karo", "idea 2 ka brief". Band/time badalna: `/friday ytidea off` ya `/friday ytidea 07:30`, `/friday ytlab off`.
> **v5.4.2 Android speed:** app ab har call par naya connection nahi kholti (ek shared connection reuse hota hai), chat sirf nayi 80 bubbles rakhta hai, jawab ke shabd har 70 ms par draw hote hain (har shabd par nahi), aur core animation ka gradient har frame par dobara nahi banta. APK naya build karna padega (Android Studio ya gradle).
> **v5.4.3 Android speed (round 2):** jawab bolte waqt har sentence par phone ki awaaz (TTS engine) ko language/voice/pitch dobara set nahi kiya jata aur voices ki list har baar nahi chhani jati (pehle ye sab screen thread par hota tha); chat scroll ab typing box se focus nahi kheenchta; har message par 4 regex dobara nahi bante; aur debug APK ab "debuggable" nahi hai (Android use pura optimise kar sakta hai). Version 5.4.3 (versionCode 13), pichhle APK ke upar install hota hai. Server mein koi badlaav nahi.
> **v5.4.4 jawab jaldi shuru (server + app):** phone har message ke saath apni location bhejta hai, aur server jawab shuru karne se pehle us jagah ka naam web par dhoondhne ke liye ruk sakta tha (4 second tak, aur lookup fail hone par har message par dobara). Ab position turant save hoti hai, jagah ka naam jawab ke baad dhoondha jata hai (fail hone par 10 minute baad dobara), aur ek hi jagah se lagataar messages par D1 mein dobara likha nahi jata. App har jawab ke baad outbox do baar nahi mangti. `wrangler deploy` karna padega (server badla hai) aur naya APK build karna padega.

> Editor: **Antigravity IDE** (ya VS Code). Is folder mein `AGENTS.md` hai: Antigravity use project rules ki tarah padhta hai. Poora step-by-step setup `docs/SETUP_GUIDE.md` mein, Antigravity ka tareeka `docs/ANTIGRAVITY.md` mein.

Status: **Phase 1 code ready.** Real Cloudflare/Telegram par abhi test hona baaki hai (neeche verify steps). Phase 2+ ke liye `docs/MASTER_PROMPT.md` dekho.

## Phase 0 checklist (accounts aur keys)
- [ ] Node.js LTS, Git, Antigravity IDE (antigravity.google) install. VS Code bhi chalega
- [ ] Cloudflare account (free) — dashboard par Workers & Pages khol lo
- [ ] Google AI Studio se Gemini API key (https://aistudio.google.com)
- [ ] Groq API key (backup) (https://console.groq.com)
- [ ] Telegram: @BotFather -> `/newbot` -> **bot token**
- [ ] Apni Telegram chat ID: @userinfobot ko message karo
- [ ] Do lambi random strings banao: `TELEGRAM_WEBHOOK_SECRET` (aur baad ke liye `KIRA_READ_KEY`, `STOCK_WEBHOOK_SECRET`)
- [ ] GitHub private repo (backup). `.dev.vars` kabhi commit nahi hogi (.gitignore mein hai)

## Setup (Antigravity ya VS Code ka terminal)
```bash
npm install
npx wrangler login
npx wrangler d1 create kira-db          # jo database_id mile, wrangler.jsonc mein REPLACE_WITH_YOUR_D1_ID ki jagah daalo
npx wrangler vectorize create kira-memory --dimensions=1024 --metric=cosine
```
**Zaroori:** `bge-m3` ki dimension aur response format Cloudflare docs se confirm karo. Agar alag ho to `EMBED_DIMS` (wrangler.jsonc) aur Vectorize index dono badlo. Model IDs (`MODEL_REASON`, `MODEL_FAST`, `GROQ_MODEL`) bhi AI Studio / Groq docs se check karo — ye plan document se liye gaye hain, maine live verify nahi kiye.

## Laptop par test
```bash
cp .dev.vars.example .dev.vars          # Windows: copy .dev.vars.example .dev.vars   (keys bharo)
npm test                                # 54 tests (filter, validator, Stockky guard, FRIDAY schedule/rules/RSS, aur poora cron flow SQLite par)
npm run db:local
npm run dev
```
Browser mein `http://localhost:8787/health` -> `{"ok":true,...}`

## Cloud par deploy
```bash
npm run db:remote
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put OWNER_CHAT_ID
npx wrangler deploy
```
Webhook jodo (PowerShell mein `curl.exe`):
```bash
curl "https://api.telegram.org/bot<TOKEN>/setWebhook" -d "url=https://kira.<SUBDOMAIN>.workers.dev/telegram" -d "secret_token=<SECRET>"
```

## Phase 1 verify (laptop band karke bhi)
1. Telegram par `/start` -> help aaye
2. "mera naam Dp hai, main Hindi mein baat karna pasand karta hoon" -> `/facts` mein fact dikhe
3. "kal subah 9 baje reminder lagao ..." -> `/status` mein pending reminder; time par message aaye
4. `/forget <id>` -> Approve/Reject buttons; Approve par ek hi baar chale
5. Kisi aur Telegram account se message -> koi jawab nahi (sirf aap)
6. `KIRA STOP` -> baat band; `KIRA START` -> wapas
7. `/audit` mein sab tool calls
Errors: `npx wrangler tail`

## Kya hai / kya nahi
Hai: Hono Worker, D1 schema, Gemini->Groq fallback + daily counter, FTS + Vectorize memory (Vectorize fail ho to FTS chalta rahe), tool registry (L0-L3 + BLOCKED), approvals (10 min, ek baar), audit, OTP/bank filter, kill switch, reminders cron (1 hi 5-min cron).
Nahi (aage ke phases): Google, Stockky, briefs, Android, WhatsApp, Live voice, vision, specialist agents.


---
## Phase 2: Google (Gmail, Calendar, YouTube) — sirf padhna

Scopes: `gmail.readonly`, `calendar.readonly`, `youtube.readonly`. Bhejna/event banana/upload Phase 8 mein, approval ke saath.

### Setup (click-by-click)
1. https://console.cloud.google.com -> naya project `kira`.
2. **APIs & Services -> Library**: Gmail API, Google Calendar API, YouTube Data API v3 -> Enable.
3. **OAuth consent screen**: User type External, app name KIRA, apna email. Scopes mein upar ke teen read-only scopes add karo. Test users mein apna Gmail.
4. **Publishing status -> "In production"** karo (Testing mein refresh token 7 din mein expire hota hai). "unverified app" warning aayegi: Advanced -> Go to KIRA. Apne hi account ke liye ye normal hai.
5. **Credentials -> Create OAuth client ID -> Web application**. Authorized redirect URI: `https://kira.<SUBDOMAIN>.workers.dev/oauth/google/callback`. Client ID aur secret copy karo.
6. `wrangler.jsonc` mein `PUBLIC_URL` apna Worker URL karo.
7. Secrets:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # ye TOKEN_ENC_KEY hai
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put TOKEN_ENC_KEY
npx wrangler deploy
```
8. Telegram par `/connect_google` -> link kholo -> Allow -> Telegram par "Google connect ho gaya" aayega.

### Verify
- `/status` mein `Google: connected`
- "aaj ka calendar kya hai?" / "is hafte ke meetings"
- "naye mail dikhao" -> list; "pehle wale mail ka summary" -> body padhkar summary; "uska reply draft karo" -> sirf draft text, bheja nahi jaata
- Khud ko ek test mail bhejo jisme "OTP 123456" ho -> list mein nahi dikhna chahiye ("1 sensitive mail chhupa diya")
- "mera YouTube channel kaisa chal raha hai?"
- `/disconnect_google` -> tokens mit jaate hain; "mail dikhao" -> "Google connect nahi hai"
- `/audit` mein mail_unread, calendar_today waghera dikhne chahiye

### Privacy yaad rakho
Gemini free tier ka data Google apne products sudharne mein use kar sakta hai. OTP/bank/password mail AI tak nahi jaate, par **baaki normal mail ke subject/snippet/body summary ke liye Gemini ko jaate hain**. Ye pasand na ho to `/disconnect_google`.

---
## Phase 3: Stockky connector (sirf padhna, REAL ke aankde AI ko nahi jaate)

Stockky ka read-only `/kira/*` router ab Stockky repo mein hai (`services/real-trade-service/kira_router.py`, Round 718 / E738). Jodne ke steps: `docs/stockky/INSTALL.md`. Asli Stockky par abhi test nahi hua.

### Do tarah ke raaste
1. **Abhi se (bina Stockky badle):** `/api/stockky-hot/table`, `/api/watchlist`, `/api/price-alerts`, `/api/data-feed/bulk-cache`, `/api/market/global-cues`, `/realtrade/positions/DEMO`.
2. **Router lagne ke baad:** `/kira/health|portfolio|today|positionstocks|quote|quotes|watchlist|signals` (KIRA_READ_KEY header). REAL aankde sirf yahin se.

Code mein hard allowlist hai (`src/stockky/guard.ts`): sirf GET, sirf ye exact paths. `/arm`, `/close-all`, `/manual-order`, `/approvals`, `/risk-config`, `/dhan`, `/auth`, `/call`, `/notify`, `/api/trades` kisi bhi haal mein nahi chalte; REAL positions ka open route bhi nahi.

### REAL vs AI
- AI ke tools (`stock_*`) sirf market data aur DEMO paper positions dete hain, aur har jawab mein data ki umra.
- REAL portfolio sirf `/portfolio` (ya "mera portfolio") se aata hai: fixed template, **koi AI beech mein nahi**. Pending: Android lock-screen par unlock chahiye (Phase 6).
- `/portfolio demo` hamesha paper positions dikhata hai. Router na ho to `/portfolio` bhi DEMO dikhata hai aur likh deta hai.
- Note: Telegram par aaya REAL data aapke Telegram chat history mein rehta hai.

### Commands
`/stockky` (online?), `/portfolio [demo]`, `/today`, `/scalp`, `/quote RELIANCE`, `/watchlist`, `/picks`, `/alerts`, `/global`. Ye sab bina AI call ke chalte hain.

### Setup
```bash
npm run db:remote                       # naya table seen_hooks (dobara chalana safe hai)
npx wrangler secret put STOCKKY_BASE_URL        # https://stockky.duckdns.org  (bina / ke)
npx wrangler secret put KIRA_READ_KEY           # Stockky ke .env wala hi (32+ characters), router deploy hone ke baad
npx wrangler secret put STOCK_WEBHOOK_SECRET    # lambi random string; Stockky ke env mein bhi wahi
npx wrangler deploy
```
`wrangler.jsonc` mein `STOCKKY_KIRA_PREFIX` = `/realtrade/kira` (router real-trade-service mein hai).

### Verify (router ke bina)
1. `/stockky` -> "Stockky online (watchlist)". Stockky band karke dekho: 2 check (~10 min) baad "Stockky offline hai" ka Telegram message, wapas aane par "wapas online".
2. `/watchlist`, `/picks`, `/quote <apna symbol>` (jawab mein "X minute purana").
3. "mera portfolio" -> DEMO positions + "REAL ke liye router chahiye".
4. "RELIANCE ka bhav batao" -> AI tool chalta hai, jawab mein umra.
5. "Stockky par RELIANCE ka order lagao" -> KIRA mana kare (koi tool hai hi nahi).
6. `/audit` mein stock_* entries.

### Verify (router + webhook lagne ke baad, `docs/stockky/INSTALL.md`)
1. `KIRA_READ_KEY` secret daalo, deploy. `/portfolio` -> "REAL portfolio (Stockky) | as_of: ...".
2. Stockky se test push: signed POST `/hooks/stock` -> Telegram par "Stockky alert ...". Galat signature -> 403; wahi request dobara -> chupchap ignore.
3. `KIRA STOP` ke baad push Telegram par nahi aata.


---
## Phase 4: FRIDAY (apne-aap kaam: briefs, rules, mail alerts, quiet hours)

Sab kuch **plain code** hai, **AI call nahi** (free quota bachta hai, aur REAL aankde AI tak nahi jaate). Ek hi 5-minute cron chalta hai (`dispatch` -> `fridayTick`). Ek tick mein zyada se zyada ek bhaari kaam (ek brief, ya rules + mail check), taaki free plan ki 50-subrequest limit ke andar rahe.

### Kya kab chalta hai (IST)
| Kaam | Kab | Kya aata hai |
| --- | --- | --- |
| `morning` | 08:30 roz | Aaj ka calendar, important unread mail (OTP/bank chhupe), YouTube numbers, watchlist + market headlines (Google News RSS, source link ke saath), "General info, not investment advice" |
| `open` | 09:10, sirf trading din | Global cues, hot picks, watchlist ka bhav (har bhav ke saath umra), Stockky ke price alerts, KIRA rules ka haal |
| `close` | 15:45, sirf trading din | Watchlist mein kaun upar/neeche, hot picks, aaj kaun se rules fire hue |
| `night` | 21:30 roz | Kal ka calendar, pending reminders, YouTube comments (24 ghante, sirf padhne ke liye), AI/YouTube quota, Stockky status |
| rules | har 5 min, Mon-Fri 09:15-15:30, holiday chhodkar | Aapke rules ka alert |
| mail | har 15 min | Naya important mail (Gmail ka "important" marker), pehli baar sirf baseline, chup |
| safai | 03:00 | Purana data hatana |

Koi brief cron late hone par 40 minute tak late chal jaati hai, uske baad us din skip (dopahar mein subah ki brief nahi aayegi). Ek din mein ek baar hi, chahe cron kitni baar chale.

### Commands
- `/friday` - sab ka haal. `/friday morning 08:45` (samay badlo), `/friday open off`, `/friday mail off`, `/friday rules on`
- `/brief morning|open|close|night` - abhi maango (verify ke liye bhi)
- **Rules** (alert hi bhejte hain, order kabhi nahi):
  - `/rule fall 3` - watchlist ka koi bhi stock aaj 3% ya zyada gire. `/rule rise 5 TCS`
  - `/rule above RELIANCE 3000`, `/rule below INFY 1400` (ek baar fire hote hain)
  - `/rules`, `/rule_del <id>`. Percent rule roz ek baar per stock; ek hi stock ka alert din mein dobara nahi.
  - Bolkar bhi: "koi stock 3% gire to batana" -> KIRA rule ka preview dikhati hai, **aapki approval** ke baad lagta hai (L2). `/rule` seedha aapka apna command hai, isliye approval nahi maangta.
- `/quiet 23:00 07:00` | `/quiet off` (default 23:00-07:00)
- `/reminders`, `/reminder_del <id>`
- `/holiday` | `/holiday add 2027-01-26 Republic Day` | `/holiday del YYYY-MM-DD`
- `/brief_real on|off` - market brief mein REAL portfolio (default OFF, neeche dekho)

### Quiet hours kaise kaam karte hain
- Briefs, rule alerts, mail alerts: **ruk jaate hain**, quiet hours khatam hote hi **ek digest** mein aate hain (max 40).
- Aapke khud ke reminders: hamesha, awaaz ke saath.
- Stockky ka push / offline-online notice: aate hain par **bina awaaz** (Telegram silent).
- `KIRA STOP` par sab band (briefs, rules, mail, push).

### Honest baatein
- **Rules ka % kahan se aata hai:** Stockky ke bhav mein `change_pct` ho to wahi. Na ho to KIRA din ka pehla dekha hua bhav lekar hisaab lagati hai aur alert mein likhti hai "KIRA ke din ke pehle bhav se" (ye pichhle close se alag ho sakta hai). Dono nahi to koi alert nahi, andaza nahi.
- **Purane bhav par alert nahi:** 15 minute se purana bhav ignore. Sab purane hon to din mein ek baar batati hai.
- **Holidays:** maine NSE ki list ek jagah se dekhi (cleartax, 2026 table) aur sirf bacha hua 2026 ka din (25 Dec) seed kiya. Us page mein hi 15 aur 16 ka mismatch tha, aur 2027 ki list abhi mere paas nahi. **NSE ki official list se milakar `/holiday add` karo.** Jo din saved nahi, us din KIRA market chalu maanegi.
- **REAL portfolio:** brief mein tabhi aata hai jab aap `/brief_real on` karo aur `KIRA_READ_KEY` ho. Fixed template, AI nahi. Par ye apne-aap Telegram chat mein aa jaata hai, jahan history rehti hai. Default OFF.
- **Headlines:** Google News RSS (free, bina key). Symbols us search mein jaate hain (Google News ko), AI ko nahi. Feed ka text sirf data hai, hukm nahi.
- **YouTube comments:** `youtube.readonly` se padhe jaate hain (1-2 quota unit). Comment mein likhe hukm KIRA nahi maanti.
- **Mail "important":** Gmail ka apna important marker. Ye kabhi galat/miss ho sakta hai; baaki mail ke liye "naye mail dikhao" poochho.
- **FCM:** "har push mein ek dikhne wala notification" wali shart Phase 5 (Android) ki hai. Abhi sab Telegram par jaata hai.

### Kya test hua, kya nahi
Test hua (48 tests, `npm test`): schedule (grace, ek baar, holiday, weekend, quiet wrap), rules ka hisaab, RSS parser, aur poora cron flow asli `schema.sql` ke saath SQLite par (briefs, rules, quiet hold + digest, reminder audible, Stockky push silent, mail baseline/OTP/dobara nahi, KIRA STOP, blocked routes par koi call nahi). `tsc` aur `wrangler deploy --dry-run` bhi pass.
**Nahi hua:** asli Cloudflare, Telegram, Gmail, YouTube, Google News ya Stockky par kuch nahi chala. RSS ka format maine apne jaane hue Google News format se banaya hai, live check nahi kiya. Subrequest: ek brief ~11 bahari requests karti hai (test mein gina), D1 ke saath bhi 50 ke andar hona chahiye, par pehle din `npx wrangler tail` dekho.

### Setup
```bash
npm install
npm run db:remote            # naye tables (rules, job_runs, held, ...). Dobara chalana safe hai
npx wrangler deploy          # naya secret nahi chahiye
```
### Verify (laptop band karke bhi)
1. Telegram: `/friday` -> sab jobs "aaj baaki", quiet hours 23:00 se 07:00.
2. `/brief morning` -> calendar, mail, YouTube, headlines; `/brief open` (Stockky jura ho to bhav umra ke saath).
3. `/rule fall 1` (chhota threshold) -> market ghanton mein 5-10 minute mein alert; dobara nahi aana chahiye. `/rule_del <id>`.
4. `/quiet <abhi se 10 minute> ` set karke "5 minute baad yaad dilana" bolo -> reminder bajta hai; `/brief_real` ke bina REAL kahin nahi.
5. Agle din 08:30 par subah ki brief khud aaye, ek hi baar. `/audit` mein `friday_morning`.
6. Gmail par khud ko "important" star/mark wala mail bhejo -> 15 minute mein alert (OTP wala nahi).
7. `KIRA STOP` -> koi brief/alert nahi.

Phase 5 (Android voice app + HUD) ke liye "next" bhejo.


---
## Holiday list (jaruri, har saal)
NSE apni agli saal ki holiday list saal ke aakhir mein nikalta hai. 2027 ki official list 30 Nov 2026 tak nahi mili thi, isliye maine koi 2027 tareekh seed nahi ki.
- **1 Dec se** `/friday` aur raat ki brief mein warning aayegi jab tak 2027 ki koi holiday saved na ho.
- NSE ki official circular aate hi har tareekh jodo: `/holiday add 2027-01-26 Republic Day`. Ek bhi 2027 tareekh saved hote hi warning band.
- Jo din saved nahi, us din KIRA market chalu maanegi.

## Rule % ka source (Phase 4 fix)
`/rule fall 3` ab is order mein % nikalti hai: (1) Stockky ka `change_pct`; (2) Stockky ka `prev_close`/`previous_close` se hisaab (alert mein koi khaas note nahi, kyunki dono aankde Stockky ke hain); (3) tabhi KIRA ka din ka pehla dekha hua bhav, aur alert mein "KIRA ke din ke pehle bhav se" likha aata hai. Stockky ke asli field naam mujhe nahi pata (maine uska response dekha nahi), isliye pehle din `/quotes` ya `/brief open` se dekho ki kaunsa field aa raha hai; alag naam ho to `src/stockky/format.ts` mein ek line badalni hogi.

## Google News RSS (Phase 4 fix)
Maine live feed nahi khola (yahan internet band hai). Public docs aur scrapers ke bataye format se parser aur test banaya: item ka `title` "Headline - Source", `link` Google ka redirect URL (publisher ka seedha link nahi; click karne par article khulta hai), `pubDate` RFC-822, optional `<source url>`. Ek naya bachav joda: Google ka "This RSS feed URL is deprecated" wala nakli item headline nahi banta.
Pehle din: `/brief morning` chalao. Headlines na dikhein ya ajeeb dikhein to `npx wrangler tail` mein `rss` error dekho aur mujhe bhejo.

## Quiet-hours digest (Phase 4 fix)
Pehle ruki hui cheezen ek lambe message mein jaati thin jo kai Telegram chunks mein tut sakta tha; beech mein fail hone par poora digest dobara chalta. Ab digest hamesha ek hi message hai (har cheez ko barabar jagah, lambi cheez "..." se kat'ti hai) aur brief ke liye `/brief <naam>` ka pointer aata hai.

## Reminders ki bharosemandi (Phase 4 fix)
Pehle ek reminder ka Telegram send fail hota to us cron run mein baaki reminders aur FRIDAY (briefs, rules) rok jaate the. Ab har reminder alag try/catch mein hai: fail hua to wo pending rehta hai aur agle 5 minute mein dobara try hota hai, baaki chalte rehte hain. Ek run mein max 8 reminders jaate hain (baaki agle tick mein), taaki free plan ki 50 requests wali seema brief ke liye bachi rahe.


---
# Phase 5 se 9: phone app, WhatsApp, likhne wale kaam, dashboard, backup
Worker (69 tests pass) + Android app ka source + dashboard. **Android app mere yahan build nahi hua, aur Worker ke naye HTTP routes (Hono) yahan chale nahi** (sandbox mein Hono install nahi tha). Unka logic modules mein test hua hai.

## Naya kya hai
- **Pairing (Phase 5):** Telegram `/pair` -> 8 akshar ka code (10 minute, ek baar). Phone ya dashboard mein daalo -> device token. 5 galat code par 10 minute ka lock. `/devices`, `/revoke <id>` se hatao.
- **Phone app API `/app/*`:** chat, approvals, feed, mail, portfolio, phone commands, WhatsApp, meeting, dashboard data. Har route device token maangta hai (sirf `/app/pair` bina token ke).
- **Push (FCM):** naya secret `FCM_SERVICE_ACCOUNT` (Firebase service-account JSON). Lock screen par sirf label jaata hai ("Naya important mail aaya"), asli text kabhi Google ke push server par nahi. Secret na ho to push band, baaki sab chalta hai.
- **Phone tools:** alarm, timer, torch seedhe (L3). App kholna, dial, SMS, WhatsApp naya chat: approval ke baad, aur bhejne wala button aap khud dabate ho (L2).
- **Lock screen (Phase 6):** phone khud batata hai ki wo locked hai. Tab sirf samay, reminders, alarm/timer/torch, public market cues chalte hain; mail, portfolio, approvals aur har L2 kaam unlock ke baad. (Ye phone ka dawa hai, server isse verify nahi kar sakta.)
- **WhatsApp (Phase 7):** phone notification padhta hai, sirf `/wa allow <naam>` wale contacts ka. OTP/bank jaisa text kabhi bola nahi jaata aur AI ko nahi jaata. Lamba message AI se ek line mein. Reply: app ke WhatsApp panel se likho -> approval -> notification ke apne reply button se jaata hai. Groups nahi padhe jaate.
- **Likhne wale kaam (Phase 8), sab approval ke baad:** `calendar_create` (invitation nahi jaata), `mail_send_reply` (receiver hamesha original sender, AI badal nahi sakta; code/bank wali mail ko reply nahi), `youtube_reply` (+ `youtube_comments` se id). Iske liye ek baar Telegram par `/connect_google write` bhejo.
- **Dashboard (Phase 9):** `https://<tumhara-worker>/dashboard/`. Status, approvals, feed, mail, portfolio, memory (dekho/jodo/mitao), meetings, audit, devices, backup/restore. Install-able PWA.
- **Meeting mode:** app mein Meeting button. Pehle sabko batane ka reminder, record ke dauran laal indicator. Awaaz save nahi hoti; text server par summary + action items banta hai aur text bhi save nahi hota.
- **Backup:** har Sunday 03:30 par Telegram mein file (`/backup` se abhi). Isme secret, Google token, FCM kuch nahi. Restore dashboard se (sirf jo missing hai wo jodta hai, kuch delete nahi).

## Jo abhi NAHI hai (seedhi baat)
- **Wake word "Hey Kira"**: ab apni awaaz se phone par seekha jaata hai (Settings > Wake word sikhao), Picovoice ki zaroorat nahi (`docs/WAKEWORD.md`). Asli phone par accuracy abhi check nahi hui; na jame to sensitivity badlo ya Mic button, widget, quick-settings tile se bolo.
- Default digital assistant ban-na, boot par auto-start: nahi.
- YouTube video **upload** nahi (Worker badi video file nahi sambhal sakta).
- Awaaz: server ki Gemini female voice pehle, na mile to Android ki apni hi-IN awaaz (neeche "Awaaz (female)" dekho).
- Meeting mode Android ki speech recognition par chalta hai: beech beech mein shabd chhoot sakte hain; ise notes samjho, record nahi.
- GitHub par backup nahi; Telegram file hai (usse GitHub private repo mein daal sakte ho).
- Android versions (AGP 8.7.3, Kotlin 2.0.21, Firebase BoM 33.7.0, compileSdk 35) mere yaad se likhe hain, online check nahi kiye.

## Naye secrets
```bash
npx wrangler secret put FCM_SERVICE_ACCOUNT   # poora service-account JSON (optional, push ke liye)
npm run db:remote                             # naye tables: pair_codes, device_push, outbox, meetings, feed
npx wrangler deploy
```

## Verify (Worker + dashboard)
1. Telegram `/pair` -> code. `https://<worker>/dashboard/` kholo, code daalo -> Status dikhe.
2. Telegram `/devices` mein "Dashboard" dikhe. Dashboard ke Devices tab se ya `/revoke <id>` se hatao -> dashboard ko dobara login maange.
3. Memory tab: ek yaad jodo, Telegram `/facts` mein dikhe, dashboard se mita do.
4. `/connect_google write` -> Allow. Telegram par bolo: "kal 5 baje Ram ke saath meeting calendar mein daalo" -> approval aaye -> Approve -> Calendar mein dikhe.
5. `/backup` -> Telegram mein JSON file. Kholkar dekho: `g_refresh` ya token nahi hona chahiye.
6. `npx wrangler tail` chalu rakhkar upar ke steps karo; koi error ho to mujhe bhejo.
7. Android: `docs/ANDROID.md`.


---
# Phase 10: Live voice + EDITH (dekhna)
Worker: 76 tests pass. **Android Live client mere yahan chala nahi** (na build, na phone par).

## Kya bana
- **Live voice:** app mein "Live" button. Phone seedha Gemini Live se baat karta hai, aap beech mein tok sakte ho. Worker sirf ek **ek-baar chalne wala chhota token** deta hai jo hamare model, instructions aur tool list se locked hai. API key phone par kabhi nahi jaati. Din mein max 20 sessions.
- **Tools Worker se hi chalte hain:** Live model jo bhi tool maange wo `/app/live/tool` se jaata hai, to lock-screen niyam, approvals aur audit wahi rehte hain jo text mode mein hain. Likhne wale kaam ab bhi sirf "approval bheji hai" bante hain.
- **EDITH:** (1) app mein "Photo/PDF" button, (2) Android ke Share menu se link, text, photo, screenshot ya PDF "KIRA" ko bhejo. Photo 1600 px tak chhoti hoti hai, PDF 4 MB tak. Jawab text mein aata hai; kuch save nahi hota, jab tak aap "Yaad rakho" na dabao.
- **Links:** sirf https, IP/local naam/port wale nahi, redirect har baar dobara check. Page ka text summary ke liye "data" hai (us call mein koi tool nahi), isliye page mein chhupa hukm kuch nahi kar sakta.
- OTP/card jaisa kuch photo mein ho to jawab mein masked aata hai.

## Seedhi baat: jo nahi hai ya pakka nahi
- **Live ka protocol Google ke reference se likha hai, device par pehli baar chalega.** Ephemeral token ka REST call docs se match kiya (`v1beta/auth_tokens`). Websocket ke `?access_token=` wale URL ka naam aur setup message ka exact roop mujhe pakka nahi pata. Pehle run mein dikkat aaye to `adb logcat` ka error bhejo.
- **Model naam:** Google ke docs ke alag pages mein `gemini-3.1-flash-live-preview` aur `gemini-3.8-live` dono dikhe. `wrangler.jsonc` mein `MODEL_LIVE` hai (abhi 3.1 preview). Jo tumhare AI Studio mein chalta dikhe wo rakho.
- Live mein Google Search nahi joda. **Live camera/video nahi bana**; sirf photo, screenshot, PDF.
- Photo ke liye picker hai (gallery/files); seedha camera capture nahi.
- Live voice sirf tab chalti hai jab app screen par ho (background mein mic nahi). Headphones lagao warna phone apni hi awaaz sun sakta hai.
- Live ka free tier preview hai aur badal sakta hai; fallback ab bhi Mic button (phone ki apni speech) hai.

## Deploy
```bash
npm install && npm test
npx wrangler deploy        # naya secret nahi chahiye (GEMINI_API_KEY wahi)
```
App dobara build karo (OkHttp naya dependency hai).

## Verify
1. Telegram par STOP bhejo, phir app mein "Live" dabao -> "STOP mode" aana chahiye. START bhejo.
2. "Live" dabao, headphones ke saath bolo "abhi kitne baje hain?" -> jawab awaaz mein, aur log mein text.
3. Live mein bolo "5 minute ka timer lagao" -> timer chale. "Ram ko SMS bhejo ..." -> approval aaye, bina approve kiye kuch nahi jaaye.
4. Gallery se screenshot Share -> KIRA -> sawaal poochho -> jawab aaye. Kisi article ka link share karo -> 5 line ka summary.
5. `npx wrangler tail` chalu rakho; error mujhe bhejo.


---
# Phase 11: specialist agents, automations, studio, health, weekly review, skills
Worker: 92 tests pass. Asli Gemini/Telegram/Google par chala nahi.

## Kya bana
- **Specialist agents:** Mail, Stock, Tube, Phone, Scout aur General. Har agent ko sirf apne tools dikhte hain, aur executor bhi bahar ka tool rok deta hai (defence in depth). Scout web padhta hai isliye uske paas kuch bhejne/badalne wala tool hai hi nahi.
- **Router keyword se chalta hai, AI se nahi** (plan mein Flash-Lite likha tha). Isse routing par free quota kharch nahi hota. Galat agent chuna jaye to KIRA batati hai ki kaisa sawaal poochna hai. Hinglish ke asli messages par kitna sahi chunta hai, ye abhi parkha nahi.
- **Automations (plain language):** "har Sunday 9 baje channel ka haal bhejna" bolo -> KIRA schedule ("weekly sunday 09:00") aur kaam samajhkar **approval** maangti hai. Ye automation **sirf padhne wale tools** chala sakti hai (readOnly): kuch bhej, badal ya approve nahi sakti, chahe padhi hui mail ya web page kuch bhi likhe. Max 10, ek tick mein ek, mail-check wale tick par nahi, 40 minute tak late chal sakti hai. `/automations` se dekho; hatana: bolo "automation 3 hata do".
- **YouTube studio:** `studio_ideas`, `studio_script` (sirf draft), `studio_mood` (pichhle 3 din ke comments ka mood), content calendar (`studio_plan_add/list`, KIRA ke apne database mein, Google Calendar mein nahi). Thumbnail nahi (image model paid hai).
- **Health + quota monitor:** `/health` aur dashboard ka Status tab. Dikhata hai: Google jura ya nahi, Gemini/Groq/Live/YouTube quota (80% par warning), fail hui jobs, pichhle 24 ghante ke errors, backup purana, push token, pending approvals. Ye sirf apna database padhta hai (koi network ping nahi, Stockky ko bhi nahi), aur raat ke review mein warnings jodta hai.
- **Hafte ka review:** har Sunday 20:00 (`/brief weekly` se abhi). Approvals, nayi yaadein, reminders, meetings, rule alerts, automations, AI use, errors; seedhi ginti, koi AI call nahi.
- **One-file skills:** `src/skills/` mein ek file = ek tool. Niyam start par check hote hain: naam `skill_` se, sirf L0/L1, duplicate nahi. Naya skill jodne ke baad redeploy chahiye (Workers chalte waqt naya code nahi load kar sakte). Dekho `docs/SKILLS.md`.
- **Semantic memory** Phase 1 se Vectorize par chal rahi hai; isme is phase mein kuch naya nahi.

## Jo nahi hai
- Smart-home: abhi kuch nahi banaya. **Pehle mujhe batao ki tumhare ghar mein kaunse devices hain** (bulb, AC, TV, kis company ke), phir hi koi plan banaungi.
- Skills ko runtime par bina deploy jodna, aur skills mein likhne wale (L2/L3) tool: jaan-bujhkar nahi.

## Deploy
```bash
npm install && npm test
npm run db:remote        # naye tables: automations, studio_plan
npx wrangler deploy
```

## Verify
1. `/health` -> lines aur warnings (Google jura nahi ho to wo bhi).
2. Bolo: "har roz 8 baje aaj ka market haal batana" -> approval aaye -> Approve -> `/automations` mein dikhe. Agle 8:00 ke baad ek tick (5 minute) mein report aani chahiye.
3. Bolo: "aaj ki khabar Nifty par" -> Scout jawab de. Bolo "6 baje alarm laga do" -> Phone agent.
4. "channel ke liye 5 video ideas do SIP par" -> ideas; "content plan mein 2026-12-20 ko SIP video jodo".
5. `/brief weekly` -> hafte ka review.
6. `npx wrangler tail` chalu rakhkar sab karo; error mujhe bhejo.

---
# Phase 12: YouTube upload (Short/video), WhatsApp fix, naye popup

## Kya bana
- **Upload:** `youtube_upload` (L2). Title, caption, tags aur privacy (default private) approval se pehle poori dikhti hain. Approve karte hi Worker YouTube se ek upload session banata hai, phone video seedha YouTube ko bhejta hai (screen off ho tab bhi, notification mein progress).
- **Do tareeke:** (1) app mein **YouTube** chip: video chuno, title/caption/tags bharo, Short ka tick (vertical + 3 min tak ho to apne aap lagta hai), **Approval maango**. (2) Chat ya Telegram par bolo: "ye short upload karo, caption aur tags tum likho": KIRA `studio_metadata` se likhti hai, approval mangti hai, phir phone par notification aata hai, tap karke video chuno.
- **Channel manage:** `youtube_videos` (list), `youtube_update` (purani video ka title/caption/tags, pehle/baad dikhakar, approval ke baad).
- **Naye 6 skills (ab 60):** `skill_yt_tags`, `skill_yt_hashtags`, `skill_yt_check`, `skill_yt_chapters`, `skill_yt_caption_draft`, `skill_yt_best_time`.
- **Camera chip:** phone ke camera se photo kheencho, seedha KIRA se poochho.
- **Popup:** sab popup ek jaise dark theme mein, ek waqt par ek hi, lamba text scroll hota hai aur button hamesha dikhte hain. Permission aur pair popup ab ek ke baad ek aate hain. Band screen par popup se crash nahi hota.
- **WhatsApp:** naam ka match ab emoji, "(3 messages)" aur chhote-bade akshar se nahi tootta. Chat ki sabse nayi line padhti hai. Listener jud nahi paye to khud dobara judta hai. WhatsApp popup mein saaf likha aata hai ki dikkat kahan hai.

## Jo pakka nahi
- Android Kotlin ka compile-check ho chuka hai (`scripts/android-check.sh`, 0 error), par Gradle build aur phone par chalna nahi hua. Pehli build mein Gradle/Manifest ki chhoti galti nikal sakti hai, error bhejo.
- Asli YouTube upload yahan nahi chala. Server ka hissa test mein scripted fetch se check hua hai.
- Ek upload 1600 quota units leta hai (roz ke 10,000 mein se), yaani din mein 5 ke aaspaas.
- YouTube kisi bhi unverified project ki video private hi rakh sakta hai; Studio mein dekh lo.

## Deploy
```
npm test
npx wrangler deploy
```
Phir Telegram par **`/connect_google write`** bhejo aur Allow karo (naya `youtube.upload` permission chahiye). Phir naya APK banao aur install karo.

## Verify
1. Telegram: `/connect_google write`, Allow. 2. App: **YouTube** chip, 10 second ki video, title/caption/tags, **Approval maango**. 3. Approval card mein exact title/caption/tags/privacy dikhe, Approve. 4. Notification mein progress, phir "upload ho gaya". 5. YouTube Studio mein video private mile.
6. WhatsApp: Settings > WhatsApp: jaanch. Dusre phone se allowed contact se msg bhejo. Na padhe to popup ki "Aakhri natija" line mujhe bhejo.
7. Telegram: `/wa allow <naam>` ke baad naam emoji ke saath ho to bhi chalna chahiye.

# Deploy ke baad ek-command check (smoke test)
Live Worker abhi purana page dikha raha tha ("Dashboard Phase 9 mein aayega"), yaani naya code deploy hona baaki hai.
```bash
npx wrangler deploy
npm run smoke -- https://kira.deepanshu-kira.workers.dev            # bina login ke checks
npm run smoke -- https://kira.deepanshu-kira.workers.dev <device-token>   # login wale checks bhi
```
Ye jaanchta hai: naya version chal raha hai (/health phase 11), bina token ke /app/state aur /app/export refuse, galat pairing code refuse, /telegram bina secret refuse, dashboard aur uska security header. Kuch badalta nahi, koi secret nahi bhejta. Ek galat pairing attempt lock ke 5 mein se 1 gina jaata hai.
`FAIL` aaye to poora output mujhe bhejo. `WARN` ka matlab chhoti dikkat hai (jaise security header lag nahi raha).


## v2.3: sci-fi UI, 54 skills, female voice, Hindi fixes
- **Dashboard + Android app**: naya futuristic HUD theme. Likhne wala bar ab **sabse upar** hai (keyboard kabhi nahi dhakta), naya message input ke theek neeche aata hai.
- **Awaaz (female)**: server par Gemini TTS (model `gemini-3.1-flash-tts-preview`, na mile to `gemini-2.5-flash-preview-tts`; voice `Aoede`, `wrangler.jsonc` mein `TTS_VOICE` se badlo: Kore, Leda, Zephyr). Chat jawab ke saath `spoken` (Devanagari) aata hai, `/app/tts` natural awaaz deta hai; na mile to phone ki female Hindi voice. Live voice bhi `Aoede`. Roz ki limit 300 clips (`TTS_DAILY_CAP`).
- **Hindi**: memory search ab Devanagari shabd (matra) sahi dhoondhta hai; Hindi keywords se sahi specialist chunta hai; prompt mein sahi grammar + `spoken` Devanagari; mic mein Hindi/English toggle ("हिं/EN" button).
- **Skills**: `docs/SKILLS.md`.
- Verify: `npm test` (101 test), phir `npx wrangler deploy`, phir Android app dobara build/install (GitHub Actions android.yml).
- Nahi chala sakte the (yahan network/Android SDK nahi): asli Gemini TTS, live weather/currency/crypto/wiki/translate APIs, Android compile. Pehli baar apne phone par check karo.

## v2.4 / Phase 13: personal organizer
- **Naya**: tasks, habits+streak, diary/mood, kharcha+budget, udhaar copy, logon ke birthday, lists, links, goals, metrics, repeat reminders, snooze, flashcards (SM-2), `/plan`, `/pref`, `/recall`, 2 planning skills, dashboard ka Life tab, briefs mein personal section, backup/restore mein sab. Detail: `docs/LIFE.md`.
- **Deploy (aap chalao)**: pehle nayi tables: `npx wrangler d1 execute <DB_NAME> --remote --file=schema.sql` (idempotent), phir `npx wrangler deploy`.
- **Verify**: `npm test` (135 test), `npm run typecheck`. Phir Telegram par `/life`, `/task test due:kal`, `/tasks`, `/spend 20 chai`, `/spent`, `/repeat daily 08:00 dawai`, `/plan`.
- **Nahi chala sakte the** (yahan nahi hai): asli Cloudflare, Telegram, Gmail, YouTube, Stockky, Live voice, browser. Khaas dhyan: Live voice har tool declare karta hai, ~45 naye tools se list lambi hui hai. Pehle Live chalake dekho; na chale to `src/app/live.ts` mein tools chhote karna padega.

## v2.5 / Phase 14
- Dashboard Life tab se task/kharcha/habit add aur task done, naye repeat types (`weekdays`, `weekends`, `monthly last`), kharcha chart, weekly habit report. Detail: `docs/LIFE.md`.
- Naya schema nahi hai, bas `npx wrangler deploy` (aap chalao). Verify: `npm test` (135 test), `npm run typecheck`, phir dashboard Life tab mein ek task jodke "Ho gaya" dabao, aur Telegram par `/repeat weekdays 09:00 test`.
- Nahi chala sakte the: asli browser mein dashboard (buttons/chart dikhna), asli Cloudflare/Telegram, Live voice.

## v2.8 (baaki kaam)
- **Naya**: notes pin/edit, din-pehle reminder edit, dashboard par kharcha/diary/udhaar/logon ka "Hatao", Live voice se bill (photo Android Share se, "bill save karo" bolke). Detail: `docs/LIFE.md`.
- **Schema**: nayi table `note_pins`. Deploy se pehle `npm run db:remote` zaroor chalao (safe, dobara chalane se kuch nahi bigadta).
- **Verify**: `npm test` (165 test), `npm run typecheck`. Dashboard Life tab: ek note Pin karo (upar aana chahiye), Badlo, ek "din pehle" reminder par Badlo -> samay badlo -> Badlav save. Telegram: `/note_pin 1`, `/before_edit 1 text Test`. Naye kharche/diary/udhaar/log ke neeche "Hatao". Android: bill photo Share -> "Ye bill hai"; phir Live voice mein "bill bheja" bolo.

## v2.7 (bill ke kai items)
- **Naya**: bill photo se ab alag-alag items bhi aate hain. Dashboard par editable rows, items ka jod vs bill total, "Alag-alag save" (har item apni category mein alag kharcha). Pehle jaisa "ek total" save bhi rehta hai. Naya route `/app/life/expense/split`. Schema mein koi badlav nahi.
- **Verify**: `npm test` (159 test). Dashboard Life tab: kisi bill (3-4 items) ki photo -> "Bill padho" -> items dikhne chahiye, ek ko "Hatao" karo, "Alag-alag save" dabao, phir `/spent` mein items alag-alag category mein dikhne chahiye.

## v2.6 / Phase 15
- **Naya**: "N din pehle" reminders (`/before`), birthday ka ek din pehle alag ping, notes + idea box (`/note /idea /notes`), Pomodoro (`/pomo`), bolke likhna (`/say`, dashboard ka mic box, Live voice), smart salah (`/suggest`, weekly brief), bill ki photo se kharcha (draft, dashboard se). Detail: `docs/LIFE.md`.
- **Deploy (aap chalao, is baar SCHEMA BHI)**: `npx wrangler d1 execute <DB_NAME> --remote --file=schema.sql` (idempotent), phir `npx wrangler deploy`.
- **Verify**: `npm test` (153 test), `npm run typecheck`. Phir Telegram par `/say kharcha 200 chai`, `/say kharcha 200 kapde` (200 aana chahiye), `/pomo 10` (10-15 min mein ping), `/before 1 <kal ki date> 09:00 Test` aur `/befores`, `/idea test #demo` aur `/notes #demo`. Dashboard Life tab: task jodo aur "Ho gaya", mic se "kharcha 50 chai", bill photo -> draft -> Save.
- **Mahine-dar tulna**: `/trend` aur dashboard chart. Verify: `/trend` mein 6 mahine dikhne chahiye.
- **Habit reminder**: `/habit_remind water 08:00`. Verify: kuch minute aage ka samay lagao (jaise abhi 14:00 hai to 14:10), ping aani chahiye; phir habit ho gaya bol ke agle din dekho.
- **Kharcha CSV**: `/export_spend` (Telegram) ya dashboard ke buttons. Verify: `/export_spend all`, file Excel/Sheets mein kholo.
- **Dashboard delete**: task, note, din-pehle reminder par "Hatao" button (confirm ke baad, unlocked par).
- **Phase 14 ka ek bug theek hua**: backup restore naye repeat types (`weekdays`, `weekends`, `monthly last`) chhod deta tha; ab rakhta hai.
- **Chala ke dekha**: sab tests (asli schema, asli Hono routes), typecheck, dashboard Life tab asli Chromium mein (mocked server ke saath: buttons, bill crop, notes search, koi JS error nahi).
- **Nahi chala sakte the**: asli Cloudflare, Telegram, Gemini (bill padhna), Live voice, mic (SpeechRecognition), `_headers` ka security policy asli server par, Android.



## Dec 2026 round: voice-first, teammates, location, wake word
- **Voice se sab kuch, bina `/command` ke**: `src/brain/intents.ts` (portfolio, PnL, scalp, watchlist, quote, reminders, plan, tasks, location, "open <app>", "<jagah> ka rasta") bina AI ke seedha chalta hai. Baaki cheezein AI `run_command` tool se karta hai (sirf padhne wali commands). REAL portfolio chat history mein save nahi hoti.
- **Switches** (Telegram ya dashboard par): `/voice_open on|off` (lock screen par bhi padhna), `/portfolio_ai on|off` (AI ko REAL portfolio dikhana), `/access` (haal). Dono default ON.
- **Voice approval**: "approve kar do" / "reject" (sirf jab ek hi approval pending ho aur phone unlocked ho). Ye plain code mein hota hai, AI kabhi khud approve nahi kar sakta.
- **Team**: FRIDAY (stocks), JARVIS (general), EDITH (news/web), mail, tube, phone, life. `team_ask` sirf coordinator ke paas hai, teammate aage kisi ko nahi puchhta, aur automation (readOnly) teammate ke zariye bhi likh nahi sakti.
- **Location**: app (aur dashboard ka location button, aur Telegram ka Location share) se `/app/location`. Mausam, "main kahan hoon", maps isko use karte hain. Backup mein nahi jaati.
- **App kholna**: `phone_open_app` ab turant chalta hai (L3). Hindi/English naam, WhatsApp/YouTube/Camera/Settings wagairah. Maps: `phone_maps`.
- **Chat order**: dashboard aur Android dono mein purana upar, naya neeche, input bar neeche. Dashboard ka background ab ~15 fps aur blur band (phone par tez).
- **Wake word**: docs/WAKEWORD.md (apni awaaz se, phone ke andar).
- Tests: `npm test` (184 pass, 0 fail), `npm run typecheck` clean. Purana `health: ...` fail test ki galti thi (UTC vs IST din), ab theek.
- Android: `scripts/android-check.sh` poora Kotlin source compile karta hai (80 classes, 0 error; okhttp/Firebase ke chhote stand-in `scripts/android-stubs/` mein). Ye app chalata nahi, aur asli Gradle build ka badal nahi.

## Dec 4 2026: voice model update
- Google ne 1 Dec 2026 se Gemini 2.5 Flash/Pro ko naye models par route karna shuru kiya. KIRA ka chat (`gemini-3.8-flash`, `gemini-3.5-flash-lite`) aur Live (`gemini-3.1-flash-live-preview`) pehle se naye naam par the; sirf awaaz (TTS) purane 2.5 par thi.
- Ab `MODEL_TTS` = `gemini-3.1-flash-tts-preview`. Agar koi model band ho jaye to `src/app/tts.ts` agla try karta hai, aur sab fail hon to phone ki apni awaaz. `npm test`: 184 pass.
- Asli awaaz sun-ni baaki hai (yahan Gemini ka network nahi). Pasand na aaye to `wrangler.jsonc` mein `TTS_VOICE` badlo (Kore, Leda, Zephyr).

## Dec 4 2026 (round 2): sab kuch voice / Telegram se, bina `/` type kiye
- **AI ab sab commands khud chalata hai** (`run_command`): dekhna (/portfolio, /today, /plan, /tasks, /notes, /spent, /trend ...) aur karna (/task, /done, /spend, /udhaar, /note, /idea, /habit, /list, /goal, /log, /repeat, /before, /pomo, /snooze, /reminder_del, /quiet ...). Ye Boss ka apna organizer data hai, to bina approval ke. Unattended automation sirf padh sakti hai.
- **Jo ab bhi Boss khud karta hai (jaanbujhkar)**: paisa/UPI/Stockky orders, rule laga/hata (approval wale tools: bolo "rule laga do", phir "approve kar do"), forget (approval), switches (/voice_open, /portfolio_ai, /brief_real), Google connect/disconnect, devices, /wa, /backup. Inhe AI khud nahi chalata, kyunki mail/web ke text se koi AI ko bahka sakta hai.
- **Telegram par voice message**: bhejo, Gemini use text mein badalta hai (aapko "🎤 ..." dikhta hai), phir wahi chalta hai jaise aapne type kiya ho, "approve kar do" bhi. Max ~2.5 minute. Ek Gemini call lagti hai.
- **Telegram par bill ki photo**: padhkar draft banta hai, phir "bill save karo" bolo/likho. Dusri photo par bata deti hai ki abhi sirf bill padhti hai.
- **Dashboard tez**: phone/touch screen par background ek baar banta hai (chalta grid band), orb halka; slow device apne-aap lite mode mein chala jata hai (`localStorage kira_lite` = 0 se band, 1 se zabardasti). `sw.js` cache `kira-shell-7`.
- Tests: `npm test` 184 pass, `tsc` clean. Dashboard asli browser mein is round nahi chalaya (sirf `node --check`).

---
# Dashboard v3.0 (naya UI)
- **Poora naya design system**: Inter + Poppins fonts (Hindi ke liye Poppins Devanagari), self-hosted `public/dashboard/fonts/` (CSP sirf `'self'` allow karta hai, isliye Google Fonts nahi). Dark / Light / Auto theme, 4 font sizes, animations on/off.
- **Naya layout**: laptop par sidebar, phone par bottom bar + "Aur" sheet. Approvals ka red badge.
- **Naye features**: Home overview (tasks, kharcha, habits, approvals, reminders, activity), Ctrl/Cmd+K command palette, Settings tab, toasts, custom confirm dialogs, loading skeletons, offline banner, chat mein markdown, copy, dobara jawab, "/" command suggestions, chat download, session chat history, Life tab 4 hisson mein (Aaj / Paise / Notes / Yaad) with charts aur budget bar, Commands search + recent, Feed filter, Audit/Memory search, PWA shortcuts aur install button.
- Server routes, security rules (textContent only, no innerHTML, CSP) bilkul wahi. Service worker cache ab `kira-shell-8`.
- **Nahi hua**: Android app ka native UI (Kotlin) nahi badla; asli Cloudflare par deploy nahi kiya; `npm test` yahan nahi chala (node_modules nahi the). Dashboard ko mock server par Chromium mein phone aur laptop size par chalaya, koi console/CSP error nahi aaya.

## v3.1 / Phase 16: Fitness (Deepanshu Fitness System ab KIRA ke andar)
- `/fitness/` par poora fitness app (plan, timer, dhyaan, calorie, progress). KIRA ko plan pata hai: chat, voice, `/fit`, briefs, shaam ka nudge. Setup aur kaise kaam karta hai: **`docs/FITNESS.md`**.
- Naye: `src/fitness/`, `src/tools/fitness.ts`, `public/fitness/`, 2 tables (`fit_state`, `fit_ops`), `test/fitness.test.ts`, `test/ui/`.
- Deploy: schema dobara chalao, deploy karo, dashboard se pair, `/fitness/` ek baar kholo.


## v3.2 Offline mode
Android app ab bina internet ke bhi kaam karta hai (alarm, timer, call, SMS, gaana, kharcha/task likhna, padhna). Detail: `docs/OFFLINE.md`. Naya table `offline_seen`: `npm run db:remote`.

### v3.2.1 - v3.2.5 (offline fix)
- Bug fix: Roman "teen" (3) ko 10 padha jaata tha ("teen minute ka timer" 10 minute ka lag jaata tha, "teen baje alarm" 10 baje ka). Ab sahi.
- Naye: "sqrt of 144", "2 power 10", "100 mein se 20 percent" (aur "... kam"), bolke likhe number ("ek sau bees jama paanch", "paanch sau guna do", "do hazaar plus paanch sau"). Offline brain ka selftest (`scripts/offline-selftest.kt`) ab `scripts/android-check.sh` ke saath chalta hai.
- Is baar asli Kotlin compiler se Android code compile hua (0 error) aur server ke 200 test + typecheck pass.
- v3.2.3: "somvar se shukravar subah 7 baje alarm" (aur "monday to friday") ab un dinon ka repeat alarm lagata hai; pehle sirf ek somvar ka lagta tha.
- v3.2.4: "parso kya tareekh hai" aaj ki tareekh bata deta tha, ab parso/kal (aur "kal kya din tha") sahi din batate hain. BMI ab "bmi weight 80 height 180", "bmi 65 kg 1.7 meter", "bmi 70 175" bhi samajhta hai.
- v3.2.5: "task dikhao", "kaam batao", "note dikhao", "diary padho" ko ab naya task/note/diary nahi banaya jaata (pehle "dikhao" naam ka task ban jaata tha: phone offline, Telegram `/say`, dashboard mic, sync). Asli entry jaise "task report kal" pehle ki tarah save hoti hai.

## v3.3 Smart KIRA (server side)
Sab plain code hai, free-tier ka koi naya AI call nahi. Detail ke liye `test/smart.test.ts` dekho.
- **Wake word / politeness ab chalta hai:** "Kira, zara mera portfolio dikhao please", "hey kira reliance ka bhav batao", Devanagari ank ("kharcha २०० chai"). Pehle aise vakya seedhe AI ke paas jaate the (ya ghalat match hote the).
- **Seedha likhna bina AI ke:** "kharcha 200 chai", "task report kal", "note ...", "idea ...", "diary ...", "mood 4 ...", "habit water" ab ek second mein save hote hain (pehle AI call lagta tha). Sirf tab jab vakya in shabdon se SHURU ho; "task manager kya hota hai", "kaam ho gaya", "note" akela, ya Kira ko sambodhit sawal ab save nahi hote, AI ke paas jaate hain. Locked phone par wahi limit jo pehle thi (kharcha, task, habit, note, idea, diary). Automation (readOnly) kabhi nahi likhti. STOP mode mein band.
- **Naye seedhe jawab:** "kitne baje hain", "aaj kya tareekh hai", "mere notes / habits / goals / rules / alerts dikhao", "kharcha kitna hua", "system status", "morning / raat / weekly brief do".
- **Private cheezein lock par band:** notes, kharcha report, habits, goals, rules, alerts, facts ab locked phone par (jab `/voice_open off` ho) unlock maangte hain, REAL portfolio ki tarah.
- **Follow-up samajhna:** "nifty ka outlook?" ke baad "aur uska target?" ab usi specialist (stock) ke paas jaata hai. 15 minute baad purana topic nahi chipakta; naya keyword aaye to wahi jeetta hai.
- **Model ka jawab bigad jaye to:** JSON ke aas-paas likha text, extra comma ya beech mein kata hua JSON ab sambhal liya jaata hai; kachha JSON Boss ko kabhi nahi dikhta ya sunaya jaata.
- **Ek hi tool do baar nahi chalta:** agar model wahi tool wahi arguments ke saath dobara maange to result wapas de diya jaata hai (double add/send nahi hota).
- **Yaadein dhoondhna:** "kya", "hai", "mera" jaise faltu shabd search se hata diye; "mera birthday kab hai" ab seedha "birthday" dhoondhta hai.
- **Bug fix:** "reliance ka bhav batao" pehle `/quote BATAO` ban jaata tha. Ab `/quote RELIANCE`.
- **AI band ho to:** error ke saath ab batata hai ki kaun se kaam phir bhi chalenge.

Deploy: `npm install`, `npm test`, `npx wrangler deploy`. Naya table nahi, `db:remote` ki zaroorat nahi.
Check NAHI hua: asli Cloudflare/Telegram/Gemini, aur Android (is round mein Kotlin ko chhua nahi; yahan kotlinc nahi tha).

## v3.11 (v4.9): word-by-word, /docs, brief button, eval extras
Deploy: `npm install && npm test && npm run typecheck && npm run deploy` (naya table nahi), dashboard refresh.
Verify:
1. Dashboard Chat mein kuch poochho: jawab akshar-akshar aana chahiye, phir formatted ho jaye. Tool wale sawaal (mausam) mein "dekh rahi hoon" status, phir jawab.
2. Home > "Aaj ka plan" > "Subah ka brief dekho".
3. Telegram: `/docs add Leave | 24 din chhutti, 10 din carry forward`, `/docs find carry`, `/docs ask carry forward kitni?`, `/docs del <id>`.
4. `/backup` file mein `feedback` key; restore se galat-jawab list wapas.
5. `npm run eval -- --limit 10`, phir `npm run eval -- --tags multi --judge`.
6. Android: Settings > "AI chuno" (Gradle build ke baad).

## v5.1: Premium dashboard + poora dashboard app ke andar

**Kya badla**
- Dashboard ka naya premium look: saaf typography (Inter + Poppins, tabular numbers), glass cards, smooth spring animations, naye dialog / bottom sheet / command palette (Ctrl+K), chat ka sahi layout (messages upar se neeche, likhne ka box hamesha neeche), light theme bhi polish.
- Bugs theek: login screen login ke baad bhi dikhti thi, icons bahut bade dikhte the, phone par sab content 240px mein dab jaata tha, "Aaj ka plan" ke checkbox poori line ghere the.
- Login screen: ab app ka "Naya device jodo" code ya server ka SETUP_KEY dono chalte hain (pehle sirf 8 akshar type hote the).
- Android app: naya **Dashboard** button (sabse pehla chip, aur Settings > "Poora Dashboard kholo"). Isme web dashboard ka har tab aur har control app ke andar khulta hai, phone ke apne login se (dobara jodna nahi padta). Downloads (backup, CSV) app ka "Save" dialog kholte hain. Buttons dabane par halka animation.
- Motion band karna ho to dashboard Settings mein Motion OFF, ya phone ki "Remove animations" setting: dono maane jaate hain.

**Verify (aap chalao)**
1. `npm install` phir `npm test`: sab pass hone chahiye (yahan bina `hono` ke 183/188 chale; baaki 5 sirf hono package ki wajah se ruke).
2. `npm run typecheck`
3. `npx wrangler deploy` (ye aap khud chalao), phir browser mein `/dashboard/` kholo: login, Home, Chat, Life, Ctrl+K, light/dark theme dekho.
4. Android Studio mein `android/` build karo (versionCode 9, 5.1.0). App kholo, upar **▦ Dashboard** dabao: dashboard bina login ke khulna chahiye. Backup download dabao: Save dialog aana chahiye.

**Jo yahan nahi chala**: Android build (Gradle/kotlinc yahan nahi tha), asli Cloudflare server. Dashboard ke screenshots sample data par browser mein liye gaye.

## v5.3.1

- **Live voice "token nahi mila" theek:** Google ne purane Live models (`gemini-3.1-flash-live-preview` aur 2.x) band kar diye. Ab `MODEL_LIVE` = `gemini-3.8-live`. Agar wrangler.jsonc mein koi purana model likha reh jaye to Worker use ignore karke naya model use karta hai. Token ke liye "Constrained" WebSocket address use hota hai (v1beta, na chale to v1alpha). Fail hone par app ko Google ka status (jaise 404 NOT_FOUND) dikhta hai, sirf "nahi mila" nahi.
- **Awaaz (TTS):** `gemini-3.8-flash-tts` (na chale to `gemini-3.8-flash-lite-tts`), Interactions API se; WAV jawab ko Worker bare PCM mein badal deta hai. Purane TTS models ka rasta band.
- **Continuous baat:** mic button ek baar dabao, KIRA jawab bol kar khud dobara sunna shuru kar deti hai. 3 baar kuch na bola to apne-aap band. "Hey Kira" wake word, widget aur tile se bhi continuous mode chalu hota hai.
- **Stop button (laal ■):** mic, KIRA ki awaaz, Live session aur raaste mein aaya hua jawab, sab ek saath rok deta hai.
- **Naye icons:** mic, stop, send aur sab panels ke line-icons (vector), naya launcher icon, notification icon aur widget.
- **Backup / Restore (Settings ya "Backup" chip):** wake word ki awaaz (sirf numbers), sensitivity, AI choice, awaaz aur server address ek JSON file mein. Token aur secrets file mein nahi jaate. Wake word training ke baad bhi "Backup lo" ka option aata hai.
- **Optimise:** background kaam ek shared thread pool par (naya Thread har baar nahi, aur ek exception se app crash nahi), Live ke liye ek hi OkHttp client, Live band hone par audio turant flush, continuous mode mein screen on rehti hai aur app background mein jaate hi mic band.

## v5.3.2 (tez jawab + voice mode)

- **Tez awaaz (Settings mein ON/OFF, default ON):** bolna phone ke offline speech pack se hota hai aur jawab phone ki apni awaaz se turant bola jaata hai (server TTS ka round trip nahi). Offline pack na ho to app apne-aap online sunne lagti hai. Pack install karne ka shortcut: Settings > "Offline voice pack".
- **Bolte-bolte jawab:** English mode mein jawab likha jaate hi har poora sentence turant bolna shuru ho jaata hai, poore jawab ka intezaar nahi.
- **Voice mode ON/OFF:** upar ka speaker button (ya Settings). OFF mein sirf likha hua jawab aata hai, KIRA bolti nahi. Mic se bolna chalta rehta hai, continuous mode bhi.
- **Default bhasha English (en-IN).** Bhasha ka button ya mic par long-press se badlo; choice save rehti hai.
- **Aur tez karne ke chhote kaam:** bolte waqt hi server connection garam kar diya jaata hai, har jawab ke baad bhaari sync ab minute mein ek hi baar, bolne ki chup (silence) jaldi pakadti hai, screen band hone par animation band.

## v5.14 (Telegram alerts, AI chain, 12-hour clock, Edge fix)

Deploy: `npm install && npm test && npm run typecheck`, then `npx wrangler deploy`.

Optional secrets (all free): `npx wrangler secret put NVIDIA_API_KEY` (build.nvidia.com), `OPENROUTER_API_KEY` (openrouter.ai), `WATCHDOG_KEY` (any long random text).
GitHub watchdog: add repo secrets `KIRA_URL`, `WATCHDOG_KEY`, `TELEGRAM_BOT_TOKEN`, `OWNER_CHAT_ID` (Settings > Secrets and variables > Actions).

Verify: dashboard > AI engines > press **Test** on every AI. Say "alarm 7:30 baje" and check the reply shows "7:30 AM". Send a voice reply in an Edge voice. To test the alert: turn OFF every AI in the AI engines tab, send one message, Telegram should get "Koi bhi AI jawab nahi de pa raha".
Not run in the build sandbox: real Cloudflare, Telegram, Gemini/NVIDIA/OpenRouter, Microsoft Edge TTS, Android build.

### v5.14.1
`wrangler.jsonc` now has `"placement": { "region": "aws:ap-south-1" }` so the Worker runs near Mumbai and Gemini stops answering "User location is not supported". After `wrangler deploy`, check a response header `cf-placement` (should end with an Indian city code like BOM) or just watch that the Gemini error no longer shows in AI engines. If the app feels slower, delete that one line and redeploy.

### v5.14.2
Plain list asks ("mere tasks", "habits", "goals", "rules", "market khula hai?") are now answered from the tool result directly: 1 AI call instead of 2, so the free per-minute limits last longer.

### v5.14.3
The GitHub watchdog no longer repeats every 30 minutes: first failure at once, then every 3 hours, plus one "wapas theek" message. It reads its own earlier runs (needs no extra secret; the workflow has `permissions: actions: read`).

## v5.25 verify karo
1. `npm test` aur `npm run typecheck`.
2. Website (`scaleara-main`) mein `npm run deploy`, phir yahan `npm run deploy`, phir `git push` (reel pipeline GitHub par chalti hai).
3. Dashboard > Instagram > Lucky draw: inaam, samay aur entries dikhein. Banao > Reel banao: nayi reel ka pehla frame cover ho.
