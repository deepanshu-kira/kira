-- KIRA v2 schema (Phase 1). Safe to re-run: all statements are IF NOT EXISTS.
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS facts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL DEFAULT 'fact',
  text TEXT NOT NULL,
  norm TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL DEFAULT 'ai',
  created_at INTEGER NOT NULL,
  last_used INTEGER NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS facts_fts USING fts5(text, fact_id UNINDEXED, tokenize='unicode61');

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat, id);

CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(done, due_at);

CREATE TABLE IF NOT EXISTS watchlist (symbol TEXT PRIMARY KEY, added_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  tool TEXT NOT NULL,
  level TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit(ts);
CREATE INDEX IF NOT EXISTS idx_audit_tool_status ON audit(tool, status, ts);

CREATE TABLE IF NOT EXISTS pending_actions (
  id TEXT PRIMARY KEY,
  tool TEXT NOT NULL,
  args_json TEXT NOT NULL,
  preview TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | running | done | failed | rejected | expired
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_usage (
  day TEXT NOT NULL,
  provider TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, provider)
);

-- Used from Phase 5 (Android pairing). Only a hash of the token is stored.
CREATE TABLE IF NOT EXISTS devices (
  token_hash TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0
);

-- Phase 3: replay protection for signed Stockky webhooks
CREATE TABLE IF NOT EXISTS seen_hooks (sig TEXT PRIMARY KEY, ts INTEGER NOT NULL);

-- Offline sync (phone app): one row per entry id, claimed before the entry is applied so a retry never saves twice.
CREATE TABLE IF NOT EXISTS offline_seen (id TEXT PRIMARY KEY, ts INTEGER NOT NULL);

-- Phase 4 (FRIDAY). All statements are IF NOT EXISTS / INSERT OR IGNORE, so re-running is safe.
-- One row per (job, IST day): the dispatcher claims a job by inserting here, so a brief never goes out twice.
CREATE TABLE IF NOT EXISTS job_runs (job TEXT NOT NULL, day TEXT NOT NULL, ts INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'ok', PRIMARY KEY (job, day));

-- User alert rules. kind: fall | rise | above | below. scope: 'watchlist' or one symbol.
CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  scope TEXT NOT NULL,
  value REAL NOT NULL,
  once INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
-- A rule fires at most once per symbol per IST day.
CREATE TABLE IF NOT EXISTS rule_fires (rule_id INTEGER NOT NULL, symbol TEXT NOT NULL, day TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (rule_id, symbol, day));
-- First price KIRA saw today, used only when Stockky's quote has no change % field.
CREATE TABLE IF NOT EXISTS day_ref (symbol TEXT NOT NULL, day TEXT NOT NULL, price REAL NOT NULL, PRIMARY KEY (symbol, day));

-- Important-mail alerts: ids already announced.
CREATE TABLE IF NOT EXISTS seen_mail (id TEXT PRIMARY KEY, ts INTEGER NOT NULL);

-- Messages held back during quiet hours; sent as ONE digest when quiet hours end.
CREATE TABLE IF NOT EXISTS held (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, text TEXT NOT NULL, ts INTEGER NOT NULL);

-- Market holidays (YYYY-MM-DD). Seeded with the one remaining 2026 weekday holiday; keep it current with /holiday add.
CREATE TABLE IF NOT EXISTS market_holidays (day TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '');
INSERT OR IGNORE INTO market_holidays(day,name) VALUES ('2026-12-25','Christmas');

-- Phases 5 to 9 (phone app, WhatsApp bridge, approved writes, dashboard). All IF NOT EXISTS, safe to re-run.
-- One-time pairing codes. Only a hash is stored; a code works once and expires in 10 minutes.
CREATE TABLE IF NOT EXISTS pair_codes (code_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
-- Firebase push token per paired device (token_hash points at devices.token_hash).
CREATE TABLE IF NOT EXISTS device_push (token_hash TEXT PRIMARY KEY, fcm_token TEXT NOT NULL, ts INTEGER NOT NULL);
-- Commands for the phone (alarm, torch, open app, WhatsApp reply ...). The phone claims them; they expire after 10 minutes.
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',   -- queued | claimed | done | failed | expired
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
-- Meeting mode: only the summary and action items are kept, never the raw transcript.
CREATE TABLE IF NOT EXISTS meetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  actions TEXT NOT NULL DEFAULT '[]'
);
-- What KIRA proactively sent (briefs, alerts, reminders); the phone app and dashboard show it after unlock. Capped at 30 rows.
CREATE TABLE IF NOT EXISTS feed (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, text TEXT NOT NULL, ts INTEGER NOT NULL);

-- Phase 11: plain-language automations (read-only tasks that run on a schedule) and the YouTube content plan.
CREATE TABLE IF NOT EXISTS automations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,            -- daily | weekly
  dow INTEGER,                   -- 0=Sunday..6 for weekly
  slot INTEGER NOT NULL,         -- minutes after midnight, IST
  task TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  last_day TEXT,                 -- IST day it last ran (claimed before running, so at most once a day)
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_plan (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, day TEXT, created_at INTEGER NOT NULL);

-- Phase 13: Personal OS (tasks, habits, journal, money log, people, lists, bookmarks, goals, metrics, repeating reminders, flashcards).
-- All IF NOT EXISTS, safe to re-run. Everything here is Boss's own data; nothing here can send or change anything outside KIRA.
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  due_day TEXT,                              -- YYYY-MM-DD (IST) or NULL
  prio INTEGER NOT NULL DEFAULT 2,           -- 1 high, 2 normal, 3 low
  tag TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  done_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_open ON tasks(done, due_day);
CREATE TABLE IF NOT EXISTS habits (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL COLLATE NOCASE UNIQUE, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS habit_logs (habit_id INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY (habit_id, day));
CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, text TEXT NOT NULL, mood INTEGER, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_journal_day ON journal(day);
CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, amount REAL NOT NULL, category TEXT NOT NULL DEFAULT 'other', note TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_expenses_day ON expenses(day);
-- Udhaar: amount > 0 means the person owes Boss, amount < 0 means Boss owes the person.
CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT NOT NULL, amount REAL NOT NULL, note TEXT NOT NULL DEFAULT '', settled INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS people (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL COLLATE NOCASE UNIQUE, relation TEXT NOT NULL DEFAULT '', bday TEXT, byear INTEGER, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS list_items (id INTEGER PRIMARY KEY AUTOINCREMENT, lname TEXT NOT NULL, item TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_list_items ON list_items(lname);
CREATE TABLE IF NOT EXISTS bookmarks (id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT NOT NULL UNIQUE, title TEXT NOT NULL DEFAULT '', tag TEXT NOT NULL DEFAULT '', is_read INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS goals (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, target REAL NOT NULL, progress REAL NOT NULL DEFAULT 0, unit TEXT NOT NULL DEFAULT '', due_day TEXT, done INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS metrics (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, value REAL NOT NULL, unit TEXT NOT NULL DEFAULT '', day TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_metrics_name ON metrics(name, day);
-- Repeating reminders. Once a day the 5-minute cron copies a due one into `reminders` (which then rings exactly like a normal reminder).
CREATE TABLE IF NOT EXISTS recurring (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, kind TEXT NOT NULL, dow INTEGER, dom INTEGER, slot INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, last_day TEXT, created_at INTEGER NOT NULL);
-- Flashcards with spaced repetition (SM-2).
CREATE TABLE IF NOT EXISTS cards (id INTEGER PRIMARY KEY AUTOINCREMENT, front TEXT NOT NULL UNIQUE, back TEXT NOT NULL, ease REAL NOT NULL DEFAULT 2.5, ivl INTEGER NOT NULL DEFAULT 0, reps INTEGER NOT NULL DEFAULT 0, due_day TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_cards_due ON cards(due_day);

-- Phase 15: "N din pehle" reminders, notes/idea box, Pomodoro. All IF NOT EXISTS, safe to re-run. Nothing here can send or change anything outside KIRA.
-- Dated reminders: one date (once), a day of every month (monthly) or a date every year (yearly), with one or more "days before" pings.
CREATE TABLE IF NOT EXISTS dated (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  kind TEXT NOT NULL,                -- once | monthly | yearly
  day TEXT,                          -- once: YYYY-MM-DD
  dom INTEGER,                       -- monthly: 1-31
  bday TEXT,                         -- yearly: MM-DD
  offsets TEXT NOT NULL,             -- e.g. "2,0" = 2 days before and on the day
  slot INTEGER NOT NULL,             -- minutes after midnight, IST
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
-- One row per ping already sent (the INSERT is the claim, so a ping can never go out twice).
CREATE TABLE IF NOT EXISTS dated_fired (dated_id INTEGER NOT NULL, day TEXT NOT NULL, ahead INTEGER NOT NULL, PRIMARY KEY (dated_id, day, ahead));
-- Notes and ideas. tags is stored as " work ideas " (spaces on both sides) so a tag can be matched as a whole word.
CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL DEFAULT 'note', text TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_notes_ts ON notes(ts);
-- v2.8: pinned notes (a separate table so re-running this file never fails on an existing notes table).
CREATE TABLE IF NOT EXISTS note_pins (note_id INTEGER PRIMARY KEY);
-- Pomodoro: at most one active session. The 5-minute cron moves it focus -> break -> focus and sends the ping.
CREATE TABLE IF NOT EXISTS pomo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL DEFAULT '',
  phase TEXT NOT NULL,               -- focus | break
  end_at INTEGER NOT NULL,
  work_min INTEGER NOT NULL,
  break_min INTEGER NOT NULL,
  round INTEGER NOT NULL,
  rounds INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  started_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pomo_active ON pomo(active, end_at);

-- Habit nudges: "ask me about this habit every day at HH:MM (IST) unless it is already done". last_day = the day the nudge was last handled (sent or skipped).
CREATE TABLE IF NOT EXISTS habit_nudge (habit_id INTEGER PRIMARY KEY, slot INTEGER NOT NULL, last_day TEXT);

-- v2.9 / Phase 16: Fitness (the Deepanshu Fitness System merged into KIRA). All IF NOT EXISTS, safe to re-run.
-- fit_state: ONE row. `data` is the fitness app's own state JSON (the browser app is its only writer), `u` its last-change time (last write wins),
-- `plan` is a small read-only export of the plan (tasks, meals, workout for ~9 days + short history) made by the app, so KIRA can answer without re-implementing the plan.
CREATE TABLE IF NOT EXISTS fit_state (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, u INTEGER NOT NULL DEFAULT 0, plan TEXT NOT NULL DEFAULT '{}', synced_at INTEGER NOT NULL);
-- fit_ops: things KIRA logs (chat, Telegram, voice). The app applies them to its own state and acknowledges them (applied=1); until then KIRA adds them on top when it answers.
CREATE TABLE IF NOT EXISTS fit_ops (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, day TEXT NOT NULL, val REAL NOT NULL DEFAULT 0, p REAL NOT NULL DEFAULT 0, txt TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL, applied INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_fit_ops_pending ON fit_ops(applied, id);

-- v4.3: "yeh jawab galat tha" feedback. Each row is one answer Boss marked wrong (or good); the newest 500 are kept.
-- status: new -> eval (exported as an eval case) -> fixed | ignored. path: ai | approval | fast (shortcut answers are not stored).
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  verdict TEXT NOT NULL DEFAULT 'bad',
  question TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  tools TEXT NOT NULL DEFAULT '[]',
  provider TEXT NOT NULL DEFAULT '',
  agent TEXT NOT NULL DEFAULT '',
  persona TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'app',
  status TEXT NOT NULL DEFAULT 'new'
);
CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback(status, id);

-- v4.3: running summary of older chat turns (one row per chat). Refreshed about every 10 new messages instead of on every request. upto = last message id already folded in.
CREATE TABLE IF NOT EXISTS chat_summary (chat TEXT PRIMARY KEY, summary TEXT NOT NULL DEFAULT '', upto INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL);

-- v4.5 document brain: pasted / uploaded text is split into chunks and searched with FTS (no vectors on purpose: doc chunks must never mix into fact memory or eat the free Vectorize budget).
CREATE TABLE IF NOT EXISTS docs (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, chars INTEGER NOT NULL DEFAULT 0, chunks INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS doc_chunks (id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL, idx INTEGER NOT NULL, text TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_doc_chunks_doc ON doc_chunks(doc_id);
CREATE VIRTUAL TABLE IF NOT EXISTS doc_fts USING fts5(text, chunk_id UNINDEXED, tokenize='unicode61');

-- v5.7 Nateeje (Results): every answer KIRA made on its own and every file made in the dashboard. File bytes live in result_chunks as base64 pieces (a D1 row may be 2 MB).
CREATE TABLE IF NOT EXISTS results (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL DEFAULT '', fname TEXT NOT NULL DEFAULT '', bytes INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_results_ts ON results(ts);
CREATE TABLE IF NOT EXISTS result_chunks (result_id INTEGER NOT NULL, idx INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(result_id, idx));

-- v5.7 YouTube thumbnail memory (which thumbnail was put on which video, and the CTR Boss read in YouTube Studio).
CREATE TABLE IF NOT EXISTS yt_thumbs (id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', ctr REAL, impressions INTEGER, set_at INTEGER NOT NULL, measured_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_yt_thumbs_video ON yt_thumbs(video_id);

-- v5.10: short-lived copy of web answers (6 h) so the same question does not cost another search + AI call. Trimmed by housekeeping.
CREATE TABLE IF NOT EXISTS web_cache (q TEXT PRIMARY KEY, answer TEXT NOT NULL, sources TEXT NOT NULL DEFAULT '[]', ts INTEGER NOT NULL);

-- v5.16 Shorts: one row per Short the GitHub pipeline made (pushed by shorts/engine/kira_sync.py). Newest 200 kept.
CREATE TABLE IF NOT EXISTS shorts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ist_day TEXT NOT NULL DEFAULT '',
  theme TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  video_id TEXT NOT NULL DEFAULT '',
  privacy TEXT NOT NULL DEFAULT '',
  dry_run INTEGER NOT NULL DEFAULT 0,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shorts_day ON shorts(ist_day);

-- v5.16 Jobs: every job the finder sends (jobs/kira_sync.py). key = company+title, so a repeat never resets the status.
-- status: new | queued | applied | replied | interview | offer | rejected | ignored
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  salary TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  apply_link TEXT NOT NULL DEFAULT '',
  posted TEXT NOT NULL DEFAULT '',
  match_pct INTEGER NOT NULL DEFAULT 0,
  skills TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  note TEXT NOT NULL DEFAULT '',
  notified INTEGER NOT NULL DEFAULT 0,
  first_seen INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  applied_at INTEGER,
  followup_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, match_pct);
CREATE INDEX IF NOT EXISTS idx_jobs_notified ON jobs(notified, first_seen);

-- v5.16.1 Short ideas: Boss's own ideas for the daily Short. The pipeline takes the oldest queued one (GET /ingest/short/idea)
-- and KIRA marks it used when that Short is recorded. status: queued | used | dropped
CREATE TABLE IF NOT EXISTS short_ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  created_at INTEGER NOT NULL,
  used_day TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_short_ideas_status ON short_ideas(status, id);

-- v5.16.1 Job profile: ONE row (id=1). The resume text Boss uploaded in the dashboard and the profile read from it
-- (roles, locations, skills, years, plus answers like notice period). `edited` lists the fields Boss typed himself: a new resume never overwrites those.
CREATE TABLE IF NOT EXISTS job_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL DEFAULT '{}',
  edited TEXT NOT NULL DEFAULT '[]',
  resume_text TEXT NOT NULL DEFAULT '',
  resume_name TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- v5.17 Instagram (src/instagram/). Posts Boss queued (his own confirmed click, or an approved ig tool), auto-reply rules, and comments already handled.
CREATE TABLE IF NOT EXISTS ig_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, urls TEXT NOT NULL, caption TEXT NOT NULL DEFAULT '', share_to_feed INTEGER NOT NULL DEFAULT 1,
  run_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'queued', container TEXT, media_id TEXT, permalink TEXT, error TEXT,
  tries INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ig_posts_status ON ig_posts(status, run_at);
CREATE TABLE IF NOT EXISTS ig_rules (id INTEGER PRIMARY KEY AUTOINCREMENT, words TEXT NOT NULL, reply TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, hits INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ig_comment_seen (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, action TEXT NOT NULL DEFAULT '');

-- v5.18 Daily Instagram autopilot (src/instagram/daily.ts). ig_pool = photos/videos Boss sent (Telegram or https link) waiting to be posted; ig_daily = one row per planned slot of a day (the row is claimed BEFORE anything is queued, so a slot is never planned twice).
CREATE TABLE IF NOT EXISTS ig_pool (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, src TEXT NOT NULL, ref TEXT NOT NULL, thumb TEXT NOT NULL DEFAULT '', uniq TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new',
  post_id INTEGER, created_at INTEGER NOT NULL, used_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ig_pool_status ON ig_pool(status, kind, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ig_pool_uniq ON ig_pool(uniq) WHERE uniq <> '';
CREATE TABLE IF NOT EXISTS ig_daily (
  day TEXT NOT NULL, slot TEXT NOT NULL, kind TEXT NOT NULL, run_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'claimed',
  pool_id INTEGER, post_id INTEGER, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, PRIMARY KEY (day, slot)
);
