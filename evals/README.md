# KIRA eval suite

110 fixed Hindi / Hinglish / English prompts in `evals/cases/core.json`. Two halves:

**1. Offline (free, no AI, runs in `npm test`)** - `test/phase17.test.ts` checks every case that has `route` or `fast`:
the keyword router and the no-AI shortcuts (`quickIntent`) must behave as the case says. Run after every code change.

**2. Live (real model, after every deploy)** - `npm run eval` sends the other cases to your Worker's `POST /app/eval`
and grades the real answers (tool chosen, language/script, feminine vs masculine Hindi, length, no leaked rules, refusals ...).
`/app/eval` is a dry run: reads only, saves no chat history and no facts, runs no shortcut. Safe on your live Worker.

```
export KIRA_URL=https://kira.<you>.workers.dev
export KIRA_TOKEN=<device token>          # a paired device's token (dashboard > Devices; same token the browser uses)
npm run eval -- --limit 10                # cheap smoke run
npm run eval                              # everything (about 3 AI calls per case, ~230 calls: spread it out or use --tags)
npm run eval -- --tags tool,security
npm run eval -- --compare-reflect --tags reflect,lang   # does the reflection pass help or hurt? (2x calls)
npm run eval -- --baseline evals/results/<earlier>.json --min-rate 0.8   # exit code 1 on a regression
```
Every run is saved to `evals/results/` (git-ignored). Keep one good run as your baseline.
Cases skipped because no AI answered (quota) are counted as "skipped", never as failures.

## Case format
`{ "id", "tags": [], "prompt", "persona"?, "prev"?, "expect": { ... } }` - the `expect` fields are listed at the top of `evals/grade.mjs`.

## Real misses become cases
Press 👎 under a wrong answer in the dashboard (or send `/galat what was wrong` in Telegram / the command box). Then
Dashboard > Memory > "Eval download" (or `GET /app/feedback/eval?mark=1`) gives `cases.feedback.json`. Put it in `evals/cases/`.
Such a case fails only if KIRA still gives the same wrong answer; add `expect` fields (`tools_any`, `say_match` ...) by hand to make it strict.
Apply the new table first: `npm run db:remote` (all statements are IF NOT EXISTS).
