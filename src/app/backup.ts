import type { Env } from '../types.ts';
import { audit } from '../db.ts';
import { redact } from '../security/filter.ts';
import { restoreFit } from '../fitness/store.ts';
import { istParts } from '../friday/schedule.ts';
import { datedDue, parseOffsets, type DatedRule } from '../life/logic.ts';

// Only these settings travel in a backup. Google tokens, FCM data and every secret are NEVER included.
const SETTING_OK = /^(quiet_(start|end)|job_[a-z]+|brief_real|wa_allow|pref_(home_city|monthly_budget|bday_ping|fit_nudge))$/;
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
    // Phase 13 personal data (older backups simply lack these keys and restore fine).
    tasks: await q('SELECT title,due_day,prio,tag,done,done_at,created_at FROM tasks'),
    habits: await q('SELECT name FROM habits'),
    habit_logs: await q('SELECT h.name AS name, l.day AS day FROM habit_logs l JOIN habits h ON h.id=l.habit_id'),
    journal: await q('SELECT day,text,mood,ts FROM journal ORDER BY id'),
    expenses: await q('SELECT day,amount,category,note,ts FROM expenses ORDER BY id'),
    ledger: await q('SELECT who,amount,note,settled,ts FROM ledger ORDER BY id'),
    people: await q('SELECT name,relation,bday,byear,note FROM people'),
    list_items: await q('SELECT lname,item,done,ts FROM list_items ORDER BY id'),
    bookmarks: await q('SELECT url,title,tag,is_read,ts FROM bookmarks ORDER BY id'),
    goals: await q('SELECT title,target,progress,unit,due_day,done FROM goals'),
    metrics: await q('SELECT name,value,unit,day,ts FROM metrics ORDER BY id'),
    recurring: await q('SELECT text,kind,dow,dom,slot FROM recurring WHERE active=1'),
    cards: await q('SELECT front,back,ease,ivl,reps,due_day FROM cards'),
    // Phase 15
    habit_nudge: await q('SELECT h.name AS name, x.slot AS slot FROM habit_nudge x JOIN habits h ON h.id=x.habit_id'),
    notes: await q('SELECT kind,text,tags,ts,EXISTS(SELECT 1 FROM note_pins p WHERE p.note_id=notes.id) pinned FROM notes ORDER BY id'),
    dated: await q('SELECT text,kind,day,dom,bday,offsets,slot FROM dated WHERE active=1'),
    // v4.9: answers Boss marked wrong/good (question, answer, which tool/AI), so the eval cases survive a restore. Text was already redacted when saved.
    feedback: await q('SELECT ts,verdict,question,answer,note,tools,provider,agent,persona,path,source,status FROM feedback ORDER BY id'),
    settings: (await q('SELECT key,value FROM settings')).filter((r: any) => SETTING_OK.test(r.key)),
    // Phase 16: the fitness app's own state (plan progress, weights, water, calories). The plan export and pending ops are rebuilt by the app.
    fitness: (await env.DB.prepare('SELECT data AS d, u FROM fit_state WHERE id=1').first()) ?? null,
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
  // ---- Phase 13 personal data. Each row is validated; rows already present (same natural key) are skipped, nothing is deleted.
  const day = (x: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(x)) ? String(x) : null);
  const txt = (x: unknown, n: number) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
  const fin = (x: unknown) => (Number.isFinite(Number(x)) ? Number(x) : null);
  for (const t of arr(data.tasks).slice(0, 500)) { const title = txt(t?.title, 160); if (title.length >= 2) stmts.push(env.DB.prepare('INSERT INTO tasks(title,due_day,prio,tag,done,done_at,created_at) SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE NOT EXISTS (SELECT 1 FROM tasks WHERE title=?1 AND created_at=?7)').bind(title, day(t.due_day), [1, 2, 3].includes(Number(t.prio)) ? Number(t.prio) : 2, txt(t.tag, 20), t.done ? 1 : 0, fin(t.done_at), fin(t.created_at) ?? now)); }
  for (const h of arr(data.habits).slice(0, 20)) { const n = txt(h?.name, 40); if (n.length >= 2) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO habits(name,created_at) VALUES(?,?)').bind(n, now)); }
  for (const x of arr(data.habit_nudge).slice(0, 20)) { const n = txt(x?.name, 40), sl = Number(x?.slot); if (n && Number.isInteger(sl) && sl >= 0 && sl < 1440) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO habit_nudge(habit_id,slot,last_day) SELECT id,?,? FROM habits WHERE name=?').bind(sl, sl <= istParts(now).min ? istParts(now).day : null, n)); }
  for (const l of arr(data.habit_logs).slice(0, 8000)) { const n = txt(l?.name, 40), d = day(l?.day); if (n && d) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO habit_logs(habit_id,day) SELECT id,? FROM habits WHERE name=?').bind(d, n)); }
  for (const j of arr(data.journal).slice(0, 3000)) { const t = txt(j?.text, 600), d = day(j?.day); if (t.length >= 2 && d) stmts.push(env.DB.prepare('INSERT INTO journal(day,text,mood,ts) SELECT ?1,?2,?3,?4 WHERE NOT EXISTS (SELECT 1 FROM journal WHERE ts=?4 AND text=?2)').bind(d, t, [1, 2, 3, 4, 5].includes(Number(j.mood)) ? Number(j.mood) : null, fin(j.ts) ?? now)); }
  for (const e of arr(data.expenses).slice(0, 5000)) { const a = fin(e?.amount), d = day(e?.day); if (a !== null && a > 0 && a <= 1e8 && d) stmts.push(env.DB.prepare('INSERT INTO expenses(day,amount,category,note,ts) SELECT ?1,?2,?3,?4,?5 WHERE NOT EXISTS (SELECT 1 FROM expenses WHERE ts=?5 AND amount=?2 AND day=?1)').bind(d, a, txt(e.category, 20) || 'other', txt(e.note, 80), fin(e.ts) ?? now)); }
  for (const l of arr(data.ledger).slice(0, 500)) { const a = fin(l?.amount), w = txt(l?.who, 30); if (a !== null && a !== 0 && Math.abs(a) <= 1e8 && w.length >= 2) stmts.push(env.DB.prepare('INSERT INTO ledger(who,amount,note,settled,ts) SELECT ?1,?2,?3,?4,?5 WHERE NOT EXISTS (SELECT 1 FROM ledger WHERE ts=?5 AND who=?1 AND amount=?2)').bind(w, a, txt(l.note, 80), l.settled ? 1 : 0, fin(l.ts) ?? now)); }
  for (const p of arr(data.people).slice(0, 300)) { const n = txt(p?.name, 40), bd = /^\d{2}-\d{2}$/.test(String(p?.bday)) ? String(p.bday) : null; if (n.length >= 2) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO people(name,relation,bday,byear,note,created_at) VALUES(?,?,?,?,?,?)').bind(n, txt(p.relation, 30), bd, Number.isInteger(Number(p.byear)) && Number(p.byear) > 1900 ? Number(p.byear) : null, txt(p.note, 120), now)); }
  for (const l of arr(data.list_items).slice(0, 400)) { const n = txt(l?.lname, 30).toLowerCase(), it = txt(l?.item, 60); if (n.length >= 2 && it) stmts.push(env.DB.prepare('INSERT INTO list_items(lname,item,done,ts) SELECT ?1,?2,?3,?4 WHERE NOT EXISTS (SELECT 1 FROM list_items WHERE lname=?1 AND item=?2 COLLATE NOCASE)').bind(n, it, l.done ? 1 : 0, fin(l.ts) ?? now)); }
  for (const b of arr(data.bookmarks).slice(0, 500)) { const u = String(b?.url ?? ''); if (/^https?:\/\/[^\s]{4,380}$/.test(u)) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO bookmarks(url,title,tag,is_read,ts) VALUES(?,?,?,?,?)').bind(u, txt(b.title, 100), txt(b.tag, 20), b.is_read ? 1 : 0, fin(b.ts) ?? now)); }
  for (const g of arr(data.goals).slice(0, 40)) { const t = fin(g?.target), n = txt(g?.title, 100); if (t !== null && t > 0 && n.length >= 2) stmts.push(env.DB.prepare('INSERT INTO goals(title,target,progress,unit,due_day,done,created_at) SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE NOT EXISTS (SELECT 1 FROM goals WHERE title=?1 AND target=?2)').bind(n, t, Math.max(0, fin(g.progress) ?? 0), txt(g.unit, 12), day(g.due_day), g.done ? 1 : 0, now)); }
  for (const m of arr(data.metrics).slice(0, 8000)) { const v = fin(m?.value), n = txt(m?.name, 20).toLowerCase(), d = day(m?.day); if (v !== null && n && d) stmts.push(env.DB.prepare('INSERT INTO metrics(name,value,unit,day,ts) SELECT ?1,?2,?3,?4,?5 WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name=?1 AND ts=?5 AND value=?2)').bind(n, v, txt(m.unit, 10), d, fin(m.ts) ?? now)); }
  for (const r of arr(data.recurring).slice(0, 15)) { const t = txt(r?.text, 150), slot = Number(r?.slot); if (t.length >= 2 && ['daily', 'weekly', 'monthly', 'weekdays', 'weekends', 'monthlylast'].includes(r?.kind) && Number.isInteger(slot) && slot >= 0 && slot < 1440) stmts.push(env.DB.prepare('INSERT INTO recurring(text,kind,dow,dom,slot,last_day,created_at) SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE NOT EXISTS (SELECT 1 FROM recurring WHERE text=?1 AND kind=?2 AND slot=?5)').bind(t, r.kind, Number.isInteger(Number(r.dow)) ? Number(r.dow) : null, Number.isInteger(Number(r.dom)) ? Number(r.dom) : null, slot, day(new Date(now + 19_800_000).toISOString().slice(0, 10)), now)); }
  for (const n of arr(data.notes).slice(0, 1000)) { const t = txt(n?.text, 500); if (t.length >= 2) stmts.push(env.DB.prepare('INSERT INTO notes(kind,text,tags,ts) SELECT ?1,?2,?3,?4 WHERE NOT EXISTS (SELECT 1 FROM notes WHERE ts=?4 AND text=?2)').bind(n.kind === 'idea' ? 'idea' : 'note', t, /^( [\p{L}\p{N}_-]{1,20})+ $/u.test(String(n.tags)) ? String(n.tags) : '', fin(n.ts) ?? now));
    if (n.pinned === 1 || n.pinned === true) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO note_pins(note_id) SELECT id FROM notes WHERE ts=?1 AND text=?2 ORDER BY id DESC LIMIT 1').bind(fin(n.ts) ?? now, t)); }
  const nowParts = istParts(now);
  for (const d of arr(data.dated).slice(0, 30)) {
    const t = txt(d?.text, 150), offs = parseOffsets(String(d?.offsets ?? '').replace(/,/g, ' ')), slot = Number(d?.slot);
    const okKind = ['once', 'monthly', 'yearly'].includes(d?.kind);
    const dom = Number(d?.dom), bd = /^\d{2}-\d{2}$/.test(String(d?.bday)) ? String(d.bday) : null;
    if (t.length < 2 || !offs || !okKind || !Number.isInteger(slot) || slot < 0 || slot >= 1440) continue;
    if (d.kind === 'once' && !day(d.day)) continue;
    if (d.kind === 'monthly' && !(Number.isInteger(dom) && dom >= 1 && dom <= 31)) continue;
    if (d.kind === 'yearly' && !bd) continue;
    const o = offs.join(',');
    stmts.push(env.DB.prepare('INSERT INTO dated(text,kind,day,dom,bday,offsets,slot,created_at) SELECT ?1,?2,?3,?4,?5,?6,?7,?8 WHERE NOT EXISTS (SELECT 1 FROM dated WHERE text=?1 AND kind=?2 AND slot=?7 AND offsets=?6 AND COALESCE(day,\'\')=COALESCE(?3,\'\') AND COALESCE(dom,0)=COALESCE(?4,0) AND COALESCE(bday,\'\')=COALESCE(?5,\'\'))')
      .bind(t, d.kind, d.kind === 'once' ? day(d.day) : null, d.kind === 'monthly' ? dom : null, d.kind === 'yearly' ? bd : null, o, slot, now));
    // A ping that is already due today must not ring again just because the backup was put back.
    const rule: DatedRule = { kind: d.kind, day: d.kind === 'once' ? day(d.day) : null, dom: d.kind === 'monthly' ? dom : null, bday: d.kind === 'yearly' ? bd : null, offsets: offs, slot };
    for (const a of datedDue(rule, nowParts)) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO dated_fired(dated_id,day,ahead) SELECT id,?,? FROM dated WHERE text=? AND kind=? AND slot=? AND offsets=? ORDER BY id DESC LIMIT 1').bind(nowParts.day, a, t, d.kind, slot, o));
  }
  for (const c of arr(data.cards).slice(0, 1000)) { const f = txt(c?.front, 200), bk = txt(c?.back, 300); if (f && bk) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO cards(front,back,ease,ivl,reps,due_day,created_at) VALUES(?,?,?,?,?,?,?)').bind(f, bk, Math.max(1.3, fin(c.ease) ?? 2.5), Math.max(0, Math.round(fin(c.ivl) ?? 0)), Math.max(0, Math.round(fin(c.reps) ?? 0)), day(c.due_day) ?? new Date(now + 19_800_000).toISOString().slice(0, 10), now)); }
  const FB_STATUS = new Set(['new', 'eval', 'fixed', 'ignored']);
  const fbWord = (x: unknown, n = 24) => String(x ?? '').replace(/[^a-z0-9_:. -]/gi, '').slice(0, n);
  for (const f of arr(data.feedback).slice(-500)) {
    const question = redact(txt(f?.question, 1000));
    if (!question) continue;
    let tools: string[] = [];
    try { const t = typeof f.tools === 'string' ? JSON.parse(f.tools) : f.tools; if (Array.isArray(t)) tools = t.slice(0, 12).map((x) => fbWord(x, 40)).filter(Boolean); } catch { /* hand-edited row */ }
    stmts.push(env.DB.prepare('INSERT INTO feedback(ts,verdict,question,answer,note,tools,provider,agent,persona,path,source,status) SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12 WHERE NOT EXISTS (SELECT 1 FROM feedback WHERE ts=?1 AND question=?3)')
      .bind(fin(f.ts) ?? now, f.verdict === 'good' ? 'good' : 'bad', question, redact(txt(f.answer, 1500)), redact(txt(f.note, 500)), JSON.stringify(tools), fbWord(f.provider, 60), fbWord(f.agent), fbWord(f.persona), fbWord(f.path), fbWord(f.source, 12) || 'app', FB_STATUS.has(String(f.status)) ? String(f.status) : 'new'));
  }
  for (const s of arr(data.settings).slice(0, 50)) if (SETTING_OK.test(String(s?.key))) stmts.push(env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(s.key, String(s.value).slice(0, 300)));
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
  await env.DB.prepare('INSERT INTO facts_fts(text,fact_id) SELECT text,id FROM facts WHERE id NOT IN (SELECT fact_id FROM facts_fts)').run();
  // Fitness state is put back only when the server has none yet, or the backup is newer (never overwrites newer data).
  let fitBack = false;
  const fb = data.fitness;
  if (fb && typeof fb.d === 'string') {
    const cur = await env.DB.prepare('SELECT u FROM fit_state WHERE id=1').first<{ u: number }>();
    if (!cur || Number(fb.u) > cur.u) fitBack = await restoreFit(env, fb.d, fb.u, now);
  }
  await audit(env, 'backup_restore', 'L2', 'ok', `facts<=${nf}`);
  return `${fitBack ? 'Fitness data bhi wapas aaya. ' : ''}Restore ho gaya: ${nf} yaadein tak, reminders, watchlist, rules, holidays, meetings, tasks, habits, diary, kharche, logon, lists, goals, notes/ideas, "din pehle" reminders, feedback (galat jawab) aur settings (jo missing thi wahi judi).`;
}

/** Weekly Sunday backup as a file in Telegram. */
export async function sendBackup(env: Env, why = 'weekly'): Promise<void> {
  const { sendDocument } = await import('../telegram.ts');
  const body = JSON.stringify(await buildBackup(env));
  await sendDocument(env, String(env.OWNER_CHAT_ID), `kira-backup-${istParts().day}.json`, body, `KIRA backup (${why}). Isme koi secret ya Google token nahi hai.`);
  await audit(env, 'backup', 'L0', 'ok', `bytes=${body.length}`);
}
