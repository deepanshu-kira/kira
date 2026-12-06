# KIRA: full setup guide (Antigravity + GitHub + Cloudflare + Telegram + Google + Stockky)

Do the parts in order. Each part ends with a check. Commands go in the Antigravity terminal (open the project folder first). On Windows PowerShell write `curl.exe` instead of `curl`.

I wrote this from the project files and public docs. I did not run it on your accounts, so button names on websites may differ slightly. If a step does not match what you see, stop and tell me what the screen says.

---
## Part 1. Install the tools (one time)
1. **Node.js LTS**: nodejs.org, download the LTS version, install. Check: `node --version`.
2. **Git**: git-scm.com, install with the default options. Check: `git --version`.
3. **Antigravity IDE**: antigravity.google, install, sign in with your Google account.
4. **Android Studio**: only needed from Phase 5. Skip it for now.

## Part 2. Make the accounts and keys (one time)
Keep every key in a private note for now. Never paste a key into a chat, a file in the repo, or GitHub.
1. **Cloudflare** (free): dash.cloudflare.com, sign up.
2. **Gemini key**: aistudio.google.com, "Get API key". Copy it.
3. **Groq key** (backup brain): console.groq.com, create an API key.
4. **Telegram bot**: in Telegram open **@BotFather**, send `/newbot`, pick a name and a username ending in `bot`. Copy the **bot token**.
5. **Your chat ID**: message **@userinfobot**. It replies with a number. That is `OWNER_CHAT_ID`.
6. **Two random strings** (run each twice, once per secret):
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
   - first one = `TELEGRAM_WEBHOOK_SECRET`
   - second one = `STOCK_WEBHOOK_SECRET` (needed later, for Stockky)
7. **GitHub** account: github.com (free).

## Part 3. Put the project on GitHub (private backup)
1. Unzip `kira-v2-phase4.zip`. You get a folder called `kira`.
2. On github.com click **+ -> New repository**. Name: `kira`. Choose **Private**. Do NOT tick "Add a README". Create it.
3. Tell Git who you are (once):
   ```bash
   git config --global user.name "Your Name"
   git config --global user.email "you@example.com"
   ```
4. In the Antigravity terminal, inside the `kira` folder:
   ```bash
   git init
   git add .
   git status
   ```
5. **Stop and read `git status`.** The list must NOT contain `.dev.vars`, `node_modules`, `google-services.json` or any `.zip`. (`.gitignore` already blocks them.) Extra check, it must print nothing:
   ```bash
   git ls-files | grep -E "dev.vars|google-services|\.zip"
   ```
6. Save and upload:
   ```bash
   git commit -m "KIRA phase 4"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/kira.git
   git push -u origin main
   ```
   A browser window opens to sign in to GitHub the first time. If it asks for a password, GitHub wants a personal access token instead (GitHub -> Settings -> Developer settings -> Personal access tokens). Antigravity's Source Control panel can do the same commit and push with buttons, like VS Code.
7. **If a key ever lands on GitHub:** deleting the file is not enough, it stays in history. Make a new key at the provider (Gemini, Groq, Telegram via BotFather `/revoke`) and replace it.

**Rhythm from now on:** after every phase that works, `git add .`, `git commit -m "phase N works"`, `git push`. If an agent breaks something, `git log` shows your last good version.

## Part 4. Open it in Antigravity
Use the **Antigravity IDE** (if you only see the Antigravity app, click **Install IDE**). Full steps: `docs/ANTIGRAVITY.md`.
1. First launch: choose **Review-driven development** and keep the terminal policy on ask/review.
2. Open the `kira` folder. `AGENTS.md` in the root is read as the project rules.
3. Terminal -> New Terminal, then `npm install` and `npm test` (all tests should pass).
4. Agent panel, **Plan** mode: *"Read docs/MASTER_PROMPT.md and AGENTS.md. Do Phase 5. Show me the plan first."* Read the plan, approve, then read the walkthrough. You run deploy and secret commands yourself.

## Part 5. Cloudflare: database, memory index, secrets, deploy
1. `npx wrangler login` (browser opens, allow).
2. Create the database:
   ```bash
   npx wrangler d1 create kira-db
   ```
   Copy the `database_id` it prints into `wrangler.jsonc`, replacing `REPLACE_WITH_YOUR_D1_ID`. (It is an ID, not a secret, so it is fine on GitHub.)
3. Create the memory index:
   ```bash
   npx wrangler vectorize create kira-memory --dimensions=1024 --metric=cosine
   ```
   **Unverified:** I assumed `bge-m3` gives 1024 dimensions. Check Cloudflare's model page. If it is different, change `EMBED_DIMS` in `wrangler.jsonc` and recreate the index with that number.
4. **Model names (re-checked Dec 2026, v5.15):** `MODEL_REASON`=`gemini-3.8-flash`, `MODEL_FAST`=`gemini-3.1-flash-lite` (spare `MODEL_FAST_ALT`=`gemini-3.5-flash-lite`), `GROQ_MODEL`=`openai/gpt-oss-120b`. Free tiers change often: use dashboard > AI engines > Test to check each one. Only AIs that work without a card are used: Gemini, Cloudflare Workers AI (no key, free binding), Groq, NVIDIA NIM, OpenRouter. Cerebras and Mistral were removed (card/subscription needed).
5. Local test: `copy .dev.vars.example .dev.vars` (Mac/Linux: `cp`), fill in the keys, then `npm run db:local` and `npm run dev`. Open http://localhost:8787/health and expect `{"ok":true...}`.
6. Cloud database tables: `npm run db:remote`
7. Secrets (each command asks you to paste the value):
   ```bash
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put GROQ_API_KEY
   npx wrangler secret put NVIDIA_API_KEY       # optional, free, no card (build.nvidia.com)
   npx wrangler secret put OPENROUTER_API_KEY   # optional, free, no card (openrouter.ai/keys)
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
   npx wrangler secret put OWNER_CHAT_ID
   ```
8. `npx wrangler deploy`. It prints your URL, like `https://kira.SOMETHING.workers.dev`.
9. Open `wrangler.jsonc`, set `PUBLIC_URL` to that exact URL, and run `npx wrangler deploy` again.
10. Connect Telegram to the Worker (fill the three parts):
    ```bash
    curl "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" -d "url=https://kira.<SUBDOMAIN>.workers.dev/telegram" -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
    ```
    Expect `"ok":true`.
11. **Check:** send `/start` to your bot. Then follow "Phase 1 verify" in the README.
12. Commit the edited `wrangler.jsonc`: `git add . && git commit -m "deploy config" && git push`.

## Part 6. Google (Gmail, Calendar, YouTube: read-only)
1. console.cloud.google.com -> new project `kira`.
2. **APIs & Services -> Library**: enable Gmail API, Google Calendar API, YouTube Data API v3.
3. **OAuth consent screen**: External, app name KIRA, your email. Add the three read-only scopes (`gmail.readonly`, `calendar.readonly`, `youtube.readonly`).
4. Set **Publishing status to "In production"**. If you leave it in Testing, the login breaks every 7 days. You will see an "unverified app" warning: **Advanced -> Go to KIRA**. That is normal for your own app.
5. **Credentials -> Create OAuth client ID -> Web application**. Redirect URI exactly: `https://kira.<SUBDOMAIN>.workers.dev/oauth/google/callback`. Copy the client ID and secret.
6. Make an encryption key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
7. ```bash
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   npx wrangler secret put TOKEN_ENC_KEY
   npx wrangler deploy
   ```
8. In Telegram send `/connect_google`, open the link, Allow. **Check:** `/status` says Google: connected.

## Part 7. Stockky (read-only)
1. `npx wrangler secret put STOCKKY_BASE_URL` -> `https://stockky.duckdns.org` (no slash at the end).
2. `npx wrangler secret put STOCK_WEBHOOK_SECRET` -> the second random string from Part 2.
3. Deploy, then `/stockky` in Telegram. Expect "Stockky online".
4. **Later (REAL portfolio and instant push):** follow `docs/stockky/INSTALL.md`. It needs a small read-only router inside Stockky and `KIRA_READ_KEY`. Do that with a coding agent that can read the Stockky repo, and read Stockky's `CHANGELOG.md` first. KIRA never gets Stockky's admin password.

## Part 8. Phase 4 (FRIDAY) check
Run the 7 steps in the README ("Verify"). Day one on a trading day: `/brief morning`, `/brief open`, `/rule fall 3`, `/rules`. Look at errors with `npx wrangler tail`.
Also add the market holidays: `/holiday add YYYY-MM-DD Name` (KIRA warns you from 1 Dec if next year's list is missing).

## Part 9. Phone app, dashboard and the rest (Phases 5 to 9)
1. Deploy the Worker with the Phase 9 code: `npm run db:remote` then `npx wrangler deploy`.
2. Dashboard: send `/pair` in Telegram, open `https://<your-worker>/dashboard/`, enter the code.
3. Google write access (calendar events, mail replies, YouTube replies): send `/connect_google write` and press Allow. Every write still asks you first.
4. Push notifications are optional. They need a Firebase project: follow `docs/ANDROID.md` (google-services.json for the app, the service-account JSON as the `FCM_SERVICE_ACCOUNT` secret).
5. Build the Android app either in Android Studio or with the GitHub Actions workflow "Build KIRA APK" (details in `docs/ANDROID.md`). The app was never compiled by me, so send me any build error.
6. WhatsApp: turn on Notification access for KIRA in Android settings, then `/wa allow <contact name>` in Telegram.
7. Commit your work: `git add . && git commit -m "phase 9" && git push`.

## When something fails
- Worker errors: `npx wrangler tail`, then send the error line to me or the agent.
- Telegram silent: check the webhook with `curl "https://api.telegram.org/bot<TOKEN>/getWebhookInfo"` and look at `last_error_message`.
- A command says a secret is missing: run the matching `wrangler secret put` and deploy again.
- Do not paste real keys into any chat. Hide them as `<KEY>`.
