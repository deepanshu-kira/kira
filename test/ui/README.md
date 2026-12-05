# Browser tests (Chromium, not part of `npm test`)

Setup once: `pip install playwright && playwright install chromium`

- `fitness_ui.py` : /fitness/ page with a small mock Kira API and the real CSP from `public/_headers` (sync, ops, 401, adopt newer data).
- `fitness_e2e.py`: the same page against the REAL Worker routes and the real schema (needs `npm install`). 11 checks.
- `dashboard_fitness_e2e.py`: the dashboard Fitness tab (desktop + phone 'Aur' menu), real routes, real dashboard CSP. 17 checks.
- `dashboard_docs_ui.py`: the Memory tab Documents card (PDF -> text in the browser via vendored pdf.js, .txt, scanned PDF, wrong type, delete), real dashboard CSP, mock `/app/docs`. 10 checks. Needs `pip install reportlab` too.
- `dashboard_today_ui.py`: Home "Aaj ka plan" card (next reminder, calendar, tasks + tick, habits, birthdays, spend bar, empty/locked states, no script from server text), real CSP, mock `/app/today`. 14 checks.
- `legacy/`       : the 24 original regression scripts of the fitness app, pointed at `public/fitness/index.html`. Run `bash legacy/run_all.sh`.
  Known: `eve.py` depends on the clock (9pm), `med*.py` and `rt.py` are long (minutes), and font errors appear when offline.
- `dashboard_stream_ui.py`: Chat word-by-word answers (SSE deltas, reset, text-only, final replaces live text), real CSP, mock `/app/chat/stream`. 9 checks.
