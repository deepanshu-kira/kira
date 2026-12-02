import type { Env } from '../types.ts';
import { audit } from '../db.ts';
import { istParts } from '../friday/schedule.ts';

// Only these settings travel in a backup. Google tokens, FCM data and every secret are NEVER included.
const SETTING_OK = /^(quiet_(start|end)|job_[a-z]+|brief_real|wa_allow)$/;
const RULE_KINDS = new Set(['fall', 'rise', 'above', 'below']);

export async function buildBackup(env: Env): Promise<Record<string, unknown>> {
  const q = async (sql: string) => (await env.DB.prepare(sql).all()).results;
  return {
    app: 'KIRA', version: 1, ts: Date.now(),
    facts: await q('SELECT category,text,source,created_at FROM facts ORDER BY id'),
    reminders: await q('SELECT text,due_at FROM reminders WHERE done=0'),
    watchlist: await q('SELECT symbol FROM watchlist'),
    rules: await q('SELECT kind,scope,value,once FROM rules WHERE active=1'),
    holidays: await q('SELECT day,name FROM market_holidays'),
    meetings: await q('SELECT ts,title,summary,actions FROM meetings ORDER BY id'),
    settings: (await q('SELECT key,value FROM settings')).filter((r: any) => SETTING_OK.test(r.key)),
  };
}

const norm = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Puts a backup back (adds what is missing, never deletes). Facts go in without embeddings, so they are found by keyword
 * until they are saved again. Everything is validated; unknown keys are dropped.
 */
export async function restoreBackup(env: Env, data: any): Promise<string> {
  if (!data || data.app !== 'KIRA' || data.version !== 1) throw new Error('ye KIRA ka backup nahi lagta');
  const arr = (x: unknown): any[] => (Array.isArray(x) ? x : []);
  const stmts: D1PreparedStatement[] = [];
  const now = Date.now();
  let nf = 0;
  for (const f of arr(data.facts).slice(0, 5000)) {
    const text = String(f?.text ?? '').trim().slice(0, 400);
    if (text.length < 3) continue;
    stmts.push(env.DB.prepare('INSERT OR IGNORE INTO facts(category,text,norm,source,created_at,last_used) VALUES(?,?,?,?,?,?)')
      .bind(String(f.category ?? 'fact').slice(0, 20), text, norm(text), 'restore', Number(f.created_at) || now, now));
    nf++;
  }
  for (const r of arr(data.reminders).slice(0, 200)) if (r?.text && Number(r.due_at) > now) stmts.push(env.DB.prepare('INSERT INTO reminders(text,due_at,created_at) VALUES(?,?,?)').bind(String(r.text).slice(0, 300), Number(r.due_at), now));
  for (const w of arr(data.watchlist).slice(0, 100)) if (/^[A-Z0-9&-]{1,20}$/.test(String(w?.symbol))) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO watchlist(symbol,added_at) VALUES(?,?)').bind(w.symbol, now));
  for (const r of arr(data.rules).slice(0, 100)) if (RULE_KINDS.has(r?.kind) && Number.isFinite(Number(r.value))) stmts.push(env.DB.prepare('INSERT INTO rules(kind,scope,value,once,created_at) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM rules WHERE kind=? AND scope=? AND value=? AND active=1)').bind(r.kind, String(r.scope).slice(0, 20), Number(r.value), r.once ? 1 : 0, now, r.kind, String(r.scope).slice(0, 20), Number(r.value)));
  for (const h of arr(data.holidays).slice(0, 100)) if (/^\d{4}-\d{2}-\d{2}$/.test(String(h?.day))) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO market_holidays(day,name) VALUES(?,?)').bind(h.day, String(h.name ?? '').slice(0, 60)));
  for (const m of arr(data.meetings).slice(0, 200)) if (m?.summary) stmts.push(env.DB.prepare('INSERT INTO meetings(ts,title,summary,actions) VALUES(?,?,?,?)').bind(Number(m.ts) || now, String(m.title ?? 'Meeting').slice(0, 80), String(m.summary).slice(0, 1500), String(m.actions ?? '[]').slice(0, 2000)));
  for (const s of arr(data.settings).slice(0, 50)) if (SETTING_OK.test(String(s?.key))) stmts.push(env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(s.key, String(s.value).slice(0, 300)));
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
  await env.DB.prepare('INSERT INTO facts_fts(text,fact_id) SELECT text,id FROM facts WHERE id NOT IN (SELECT fact_id FROM facts_fts)').run();
  await audit(env, 'backup_restore', 'L2', 'ok', `facts<=${nf}`);
  return `Restore ho gaya: ${nf} yaadein tak, reminders, watchlist, rules, holidays, meetings aur settings (jo missing thi wahi judi).`;
}

/** Weekly Sunday backup as a file in Telegram. */
export async function sendBackup(env: Env, why = 'weekly'): Promise<void> {
  const { sendDocument } = await import('../telegram.ts');
  const body = JSON.stringify(await buildBackup(env));
  await sendDocument(env, String(env.OWNER_CHAT_ID), `kira-backup-${istParts().day}.json`, body, `KIRA backup (${why}). Isme koi secret ya Google token nahi hai.`);
  await audit(env, 'backup', 'L0', 'ok', `bytes=${body.length}`);
}
