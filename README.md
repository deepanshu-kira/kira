# KIRA v2 — Phase 0 to 4 (Worker + AI + Memory + Telegram + Google read-only + Stockky read-only + FRIDAY)

> Editor: **Antigravity IDE** (ya VS Code). Is folder mein `AGENTS.md` hai: Antigravity use project rules ki tarah padhta hai. Setup ke steps `docs/ANTIGRAVITY.md` mein.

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

**Maine Stockky ka code nahi dekha** (repo zip nahi mila). Isliye KIRA sirf plan mein likhe open routes use karti hai, aur unke response ke asli shape ko defensively padhti hai: shape na pehchane to "format pakka nahi" ke saath kaccha jawab dikhati hai, kuch gadhti nahi. Stockky ke `/kira/*` router ka sirf template hai (`docs/stockky/`), use apne repo mein khud (ya repo padh sakne wale coding agent se) jodna hoga.

### Do tarah ke raaste
1. **Abhi se (bina Stockky badle):** `/api/stockky-hot/table`, `/api/watchlist`, `/api/price-alerts`, `/api/quotes/bulk-cache`, `/api/market/global-cues`, `/realtrade/positions/DEMO`.
2. **Router lagne ke baad:** `/kira/health|portfolio|quote|watchlist|signals` (KIRA_READ_KEY header). REAL portfolio sirf yahin se.

Code mein hard allowlist hai (`src/stockky/guard.ts`): sirf GET, sirf ye exact paths. `/arm`, `/close-all`, `/manual-order`, `/approvals`, `/risk-config`, `/dhan`, `/auth`, `/call`, `/notify`, `/api/trades` kisi bhi haal mein nahi chalte; REAL positions ka open route bhi nahi.

### REAL vs AI
- AI ke tools (`stock_*`) sirf market data aur DEMO paper positions dete hain, aur har jawab mein data ki umra.
- REAL portfolio sirf `/portfolio` (ya "mera portfolio") se aata hai: fixed template, **koi AI beech mein nahi**. Pending: Android lock-screen par unlock chahiye (Phase 6).
- `/portfolio demo` hamesha paper positions dikhata hai. Router na ho to `/portfolio` bhi DEMO dikhata hai aur likh deta hai.
- Note: Telegram par aaya REAL data aapke Telegram chat history mein rehta hai.

### Commands
`/stockky` (online?), `/portfolio [demo]`, `/quote RELIANCE`, `/watchlist`, `/picks`. Ye sab bina AI call ke chalte hain.

### Setup
```bash
npm run db:remote                       # naya table seen_hooks (dobara chalana safe hai)
npx wrangler secret put STOCKKY_BASE_URL        # https://stockky.duckdns.org  (bina / ke)
npx wrangler secret put KIRA_READ_KEY           # abhi nahi: router lagne ke baad
npx wrangler secret put STOCK_WEBHOOK_SECRET    # lambi random string; Stockky ke env mein bhi wahi
npx wrangler deploy
```
`wrangler.jsonc` mein `STOCKKY_KIRA_PREFIX`: gateway mein router ho to `/api/kira`, real-trade-service mein ho to `/realtrade/kira`.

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
