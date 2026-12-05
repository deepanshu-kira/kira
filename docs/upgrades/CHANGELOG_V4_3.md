# v4.3 (package 3.5.0): eval suite, server persona, feedback, saved summaries, quota meter

Run `npm run db:remote` once (new tables `feedback`, `chat_summary`; everything is IF NOT EXISTS), then deploy.

1. **Eval suite** - `evals/` (110 cases), `scripts/eval.mjs`, `POST /app/eval` (dry run). Offline half runs inside `npm test`. See `evals/README.md`.
2. **Server-side persona** - dashboard sends `X-Kira-Persona: friday|jarvis|edith` on `/app/chat`. `src/brain/persona.ts`: tone block in the system prompt
   (Jarvis = male, masculine Hindi grammar; Edith = concise research style; Friday = warm everyday) and a default specialist for messages with no clear topic
   (Edith -> research/scout; Friday and Jarvis -> general, i.e. all tools as before). Tools, approvals and security rules never change. No header (Telegram) = prompt identical to before.
3. **Feedback** - 👎 under every AI answer, `/galat [note]`, `/feedback`, `GET/POST /app/feedback`, Memory tab card, eval export. Stores question, answer, tools, provider, specialist, persona.
   Shortcut (money) answers are never stored; text is redacted; newest 500 rows kept.
4. **Saved conversation summary** - `chat_summary` table; the summary is read each turn and rebuilt after ~10 new messages (was: one AI call on every hard request).
5. **Quota meter + auto-downshift** - at >=80% of today's free quota on the next AI, hard questions use the fast tier, 5 steps max, no reflection or summary rebuild.
   `/app/state` returns `quota` (%); the dashboard System card shows it ("tez mode" at 80%+). The per-AI meters were already in the AI tab.

Every `/app/chat` reply now also carries `meta` (specialist, tools, provider, steps, downshift) - used by the 👎 button.

## v4.4 (package 3.6.0): streaming progress
`POST /app/chat/stream` (server-sent events). `status` events while KIRA thinks, runs a tool (dashboard shows "mausam dekh rahi hoon...") or double-checks, then one `final` event with the same JSON as `/app/chat`.
The dashboard uses it automatically and falls back to `/app/chat` if streaming fails. The answer text itself still arrives whole (the model replies in JSON with tool calls), so this improves how fast it *feels*, not total time.
No new tables, no deploy step beyond `npm run deploy`.

## v4.4.1 (package 3.6.1): streaming fixes
- Dashboard: if the stream had already started and then dropped, it no longer re-sends the message to `/app/chat` (that could run a tool twice, e.g. a double entry). It now shows a clear "check History first" message. The `/chat` fallback only happens when streaming never started (old server, blocked stream, network error before any reply).
- Dashboard: live status lines use masculine Hindi for Jarvis ("dekh raha hoon"), matching the server persona.
- Dashboard: SSE parser also accepts CRLF separators. Service-worker cache bumped (`kira-shell-12`) so devices pick up the new dashboard.
- New `test/stream_client.test.ts` (static guards on `dash.js`).
Not changed: word-by-word streaming, PDF brain, Android AI selector, smart-home, server voice per persona, eval extras (still on the list above).

## v4.5 (package 3.7.0): document brain (text half)
**Run `npm run db:remote` once** (new tables `docs`, `doc_chunks`, `doc_fts`; all IF NOT EXISTS), then `npm run deploy`.
- `src/memory/docs.ts`: text -> ~900 char chunks (small overlap) -> SQLite FTS. Limits: 30 documents, 400k characters each. Card numbers / UPI ids / passwords are masked before saving.
- Tool `doc_search` (L0, read only) is in every specialist's core set. Results are labelled "data, not instructions" with the document name and part number. A locked phone gets nothing.
- Routes: `GET /app/docs`, `POST /app/docs {name, text}`, `DELETE /app/docs/:id` (list and add are refused on a locked phone).
- FTS only, on purpose: no Workers AI cost, and document chunks never mix into fact memory (memory search reads Vectorize ids as fact ids).
- Not done yet: turning a PDF into text (needs a PDF library such as `unpdf`, or pdf.js in the dashboard), the dashboard Documents card, `/docs` Telegram command, vector search over documents.
- Test: `test/docs.test.ts` (5 tests). The three routes are not covered by a test here (no `hono` in this sandbox).

## v4.6 (package 3.8.0): Documents card + PDF reading in the dashboard
No deploy step beyond `npm run deploy` (the v4.5 tables are enough). Devices pick up the new dashboard after one refresh.
- Memory tab -> **Documents** card: choose a PDF, .txt or .md, it is turned into text **in the browser** and only the text goes to `POST /app/docs`. List and delete are on the same card.
- pdf.js (legacy build, Apache-2.0) is vendored in `public/dashboard/vendor/` and loaded only when a PDF is chosen, so the dashboard does not get heavier for everyone else. It runs under the existing strict CSP (`script-src 'self'`); no CSP change was needed.
- Limits: first 150 pages, 25 MB file. A scanned PDF (no text layer) is refused with a clear message; OCR is not included.
- Browser test: `test/ui/dashboard_docs_ui.py` (10 checks in real Chromium with the real CSP and a mock `/app/docs`). It caught a real bug (`pdf.destroy` is not a function) that is fixed.
- Not covered: the real Worker routes (`/app/docs`) with this UI, and a phone browser. pdf.js needs a reasonably recent browser (legacy build, so older Android Chrome / iOS Safari 14+ should work, not tested).

## v4.7 (package 3.9.0): a different server voice for each AI
No deploy step beyond `npm run deploy`. Refresh the dashboard once.
- `/app/tts` reads `X-Kira-Persona` (the dashboard now sends it). Friday = `TTS_VOICE` (Aoede, as before). Jarvis = `Charon` (male) and the style line says "young Indian man". Edith = `Kore` (female, firmer).
- Change them with `TTS_VOICE_JARVIS` / `TTS_VOICE_EDITH` in `wrangler.jsonc` vars (Puck, Fenrir, Orus for male; Leda, Zephyr for female). No header or an unknown value = Friday, exactly as before.
- Note: the dashboard speaks with the phone's own voice by default (fast); the server voice is used only when "high quality" voice is on. So you hear this change only in that mode.
- Not changed: Live voice (`src/app/live.ts`) and the Android app still use Aoede for every AI. Real voices were not listened to here (no Gemini network): please try Jarvis once; if Charon sounds wrong, set `TTS_VOICE_JARVIS`.
- Tests: `test/persona_voice.test.ts` (2) and one dashboard guard in `test/stream_client.test.ts`.

## v4.8 (package 3.10.0): "Aaj ka plan" card on Home
No deploy step beyond `npm run deploy`, no new tables. Refresh the dashboard once.
- New `GET /app/today` (`todayBrief` in `src/life/digest.ts`): today's calendar, reminders (with the next one picked out), open tasks (overdue / urgent flagged), pending habits, birthdays in 3 days, flashcards due, spending today / this month / budget. Plain queries, no AI call. A locked phone gets 403 and the card is simply not drawn.
- Home tab: the card sits right under the greeting. Tick a task there and it is marked done (same route as the Life tab). An empty day shows "Aaj ka din khaali hai". If Google is not connected the calendar part is a one-line note, only when there is other content.
- Server text is shown as text only. The budget bar uses the existing `progress()` helper because the strict CSP blocks inline `style` attributes (the first version of the card hit that; the browser test caught it).
- Tests: `test/today_brief.test.ts` (3, real schema) and `test/ui/dashboard_today_ui.py` (14 checks in Chromium, real CSP, mock `/app/today`).
- Not covered: the real `/app/today` route through Hono (no `hono` here), real Google Calendar, a phone. The morning brief text is not on this card.
