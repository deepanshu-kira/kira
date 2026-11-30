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
