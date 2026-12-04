# Fitness (v3.1 / Phase 16): Deepanshu Fitness System inside KIRA

Fitness plan, timer, meditation, calorie tracker and progress now live at **`/fitness/`** on your KIRA, and KIRA itself knows the plan:
chat, voice, Telegram, dashboard, briefs and nudges can all read and log it. Original docs/PDFs of the plan: `docs/fitness/`.

## Setup (once). VS Code terminal, inside the project folder
```
npm install
npx wrangler login          # only if you are not logged in already
npm run db:remote           # adds 2 tables (fit_state, fit_ops); safe to run again
npm run deploy              # = wrangler deploy
```
Optional checks before deploying: `npm run typecheck` and `npm test`.
Then:
1. Open your dashboard `https://<your-worker>/dashboard/` (already paired = nothing to do). First time on a new browser: pair with a code from Telegram `/pair` OR from an already-paired dashboard (Devices > Naya device code).
2. Open **`https://<your-worker>/fitness/`** once. Its Settings line should say "Kira se juda hai". That first open sends the plan to KIRA.
3. Add to home screen from that page if you want an app icon.
4. Old data from the earlier standalone app: old app > Settings > backup code (copy), paste it in the new page's Restore box.

No new secret, cron or binding is needed. If `npm run db:remote` asks for a different database name, your `wrangler.jsonc` / package.json name for the D1 database is the one to use.

## Dashboard (no Telegram needed)
Dashboard > **Fitness** (sidebar on desktop; on phone: **Aur** > Fitness). Everything the commands do:
today's stats (kaam, paani, kcal, protein, streak) · +1/+2 glass · tick tasks and meals · workout list and "workout ho gaya" · add extra food · weight and waist ·
add your own task · 7-day report and weight progress · evening nudge time on/off · button to the full app (timer, meditation, plan editing).
The Home page also has a **Fitness aaj** card (kaam, paani, kcal, +1 glass). Commands tab has a Fitness group, and the command box runs `/fit`, `/water 2` etc. Logs made here show at once and the app applies them the next time it opens.
Telegram is only for the first pairing of a new browser; day-to-day nothing needs it.

## What you can say or type
Voice/chat: "aaj ka workout", "meal plan", "2 glass paani piya", "weight 73.5", "aaj ka fitness".
Commands (dashboard box or Telegram, no AI): `/fit`, `/fit week`, `/fit progress`, `/fit link`, `/workout`, `/meals`, `/water 2`, `/weight 73.5 96`
(weight, waist), `/ate 300 paneer wrap p20` (kcal, optional protein), `/fdone wa` (id or a word of the task), `/ftask text`, `/fitnudge 19:30|off`.
Briefs: morning shows workout, first meal, targets, yesterday's %; night shows what is left and tomorrow's workout. One evening nudge (default 19:30, 17:00 to 22:00) only if tasks are open.

## How it works (so you can trust it)
- The **page is the only writer** of the plan state (`fit_state`, one row, last change wins). It also sends a small read-only export of the plan made by its own code (`plan`), so KIRA never re-implements the plan.
- Anything KIRA logs becomes an **op** (`fit_ops`: water, weight, waist, task, custom, food). The page applies each op once with its own validation, acknowledges it, and pushes the new state. Until then KIRA adds pending ops on top when it answers.
- If the page is closed for days, ops wait (max 150). If the plan export is older than 8 days KIRA says "app kholo" instead of guessing.
- Tools: `fit_today/workout/meals/week/progress` (L0 reads), `fit_log_water/weight/task_done/log_food/task_add` (L3 adds). **No delete tool**; delete in the app.
  Water, weight, task-done and food also work on a locked phone (quick capture); reading back does not (unless open-voice mode is on, as for the rest of KIRA).
- Weight also goes to the organizer's `metrics`, so `/metric weight` and weekly insights stay consistent.
- Cron/briefs/nudge are plain code, zero AI. Idle cron cost: no D1 work outside 17:00 to 22:30 IST, then one read.
- Backup includes the fitness state (restored only if the server has none or the backup is newer).

## Honest notes
- `/fitness/*` files are public static files like the dashboard (no login to load the page; your data needs the token). They contain the generic plan and default numbers, never your logs. Do not put personal text in the code.
- `/fitness/` has its own CSP (`public/_headers`): scripts `'self'` only, inline styles allowed (the app styles with `style=` attributes), Google Fonts allowed. The dashboard CSP is unchanged.
- The app renders its own data with its own escaping (`esc()`), the dashboard Fitness card with textContent. Plan text, custom tasks and food names are data, never instructions.
- Tested: `npm test` (test/fitness.test.ts), Chromium tests in `test/ui/` (fitness page, dashboard tab, real Worker routes, 24 original regression scripts). Not tested: real Cloudflare, real Telegram, phone browsers, the Android app.
- Android app: no separate fitness button (not compiled or tested here). The Android voice assistant already has the fit_* tools (water, weight, task, food, today, workout), so it works by voice; the screens are in the dashboard/PWA.
