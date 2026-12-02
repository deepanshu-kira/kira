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
