// Phase 13 data layer. One place for every "personal OS" action; AI tools (src/tools/life.ts) and Telegram commands
// (src/life/commands.ts) both call these, so the rules (caps, validation, redaction) cannot drift apart.
// Everything here only touches KIRA's own database. Nothing sends, pays or changes anything outside KIRA.
import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';
import { redact } from '../security/filter.ts';
import { ToolRefusal } from '../tools/errors.ts';
import { istParts } from '../friday/schedule.ts';
import { formatISTShort } from '../lib/time.ts';
import { rs, trim } from '../skills/util.ts';
import {
  dayAdd, daysUntilBirthday, describeRepeat, dueLabel, fmtBday, fmtDay, likePat, parseAmount, parseBirthday, parseDayWord, parseRepeatWhen, repeatDue, sm2, streak,
  type RepeatRule,
} from './logic.ts';

export const CAP = { tasks: 200, habits: 20, people: 300, listItems: 400, bookmarks: 500, goals: 20, cards: 1000, recurring: 15 };

export function need(cond: unknown, msg: string): asserts cond { if (!cond) throw new ToolRefusal(msg); }
export const dayOf = (now: number) => istParts(now).day;
/** One line of plain text: control characters removed, spaces collapsed, codes/long numbers masked (same filter the AI path uses). */
export const clip = (s: unknown, n: number): string => redact(String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, n);
export const tagOf = (s: unknown): string => clip(s, 20).toLowerCase().replace(/^#/, '').replace(/[^\p{L}\p{N}_-]/gu, '');
const num = async (env: Env, sql: string, ...b: unknown[]): Promise<number> => (await env.DB.prepare(sql).bind(...b).first<{ n: number }>())?.n ?? 0;
export const present = (v: unknown): boolean => v !== undefined && v !== null && String(v).trim() !== '';
export const changed = (r: { meta: { changes?: number } }): boolean => (r.meta.changes ?? 0) > 0;

// ---------------------------------------------------------------- tasks
export interface TaskRow { id: number; title: string; due_day: string | null; prio: number; tag: string }
export const taskLine = (t: TaskRow, today: string): string =>
  `#${t.id} ${t.prio === 1 ? '❗ ' : ''}${t.title}${t.due_day ? ` [${dueLabel(t.due_day, today)}]` : ''}${t.tag ? ` #${t.tag}` : ''}`;

export async function addTask(env: Env, a: { title: unknown; due?: unknown; prio?: unknown; tag?: unknown }, now = Date.now()): Promise<string> {
  const title = clip(a.title, 160);
  need(title.length >= 2, 'Task ka naam bahut chhota hai.');
  const td = dayOf(now);
  let due: string | null = null;
  if (present(a.due)) {
    due = parseDayWord(String(a.due), td);
    need(due, 'Due date samajh nahi aayi. "2026-12-10", "aaj", "kal", "parso" ya "monday" likho.');
    need(due >= td, 'Ye due date beet chuki hai.');
  }
  const prio = present(a.prio) ? Number(a.prio) : 2;
  need(prio === 1 || prio === 2 || prio === 3, 'Priority 1 (zaroori), 2 (normal) ya 3 (kam) hoti hai.');
  need((await num(env, 'SELECT COUNT(*) n FROM tasks WHERE done=0')) < CAP.tasks, `Open tasks ${CAP.tasks} ho gaye. Pehle kuch poore ya hata do.`);
  const r = await env.DB.prepare('INSERT INTO tasks(title,due_day,prio,tag,created_at) VALUES(?,?,?,?,?)').bind(title, due, prio, tagOf(a.tag), now).run();
  return `Task #${r.meta.last_row_id} jod diya: "${title}"${due ? ` (${dueLabel(due, td)})` : ''}.`;
}

export async function listTasks(env: Env, filter = 'open', now = Date.now()): Promise<string> {
  const td = dayOf(now), f = filter.toLowerCase().trim() || 'open';
  let where = 'done=0', order = '(due_day IS NULL), due_day, prio, id', head = 'Open tasks';
  const binds: unknown[] = [];
  if (f === 'today') { where = 'done=0 AND due_day<=?'; binds.push(td); head = 'Aaj ke (aur overdue) tasks'; }
  else if (f === 'overdue') { where = 'done=0 AND due_day<?'; binds.push(td); head = 'Overdue tasks'; }
  else if (f === 'week') { where = 'done=0 AND due_day<=?'; binds.push(dayAdd(td, 7)); head = 'Is hafte tak ke tasks'; }
  else if (f === 'done') { where = 'done=1'; order = 'done_at DESC'; head = 'Haal mein poore hue'; }
  else need(f === 'open', 'filter open, today, overdue, week ya done ho.');
  const { results } = await env.DB.prepare(`SELECT id,title,due_day,prio,tag FROM tasks WHERE ${where} ORDER BY ${order} LIMIT 20`).bind(...binds).all<TaskRow>();
  if (!results.length) return f === 'done' ? 'Abhi koi poora hua task nahi.' : 'Is filter mein koi task nahi hai. 🎉';
  const open = await num(env, 'SELECT COUNT(*) n FROM tasks WHERE done=0');
  return `${head} (kul open: ${open}):\n${results.map((t) => taskLine(t, td)).join('\n')}`;
}

export async function completeTask(env: Env, id: number, now = Date.now()): Promise<string> {
  const row = await env.DB.prepare('SELECT title FROM tasks WHERE id=? AND done=0').bind(id).first<{ title: string }>();
  need(row, 'Ye task nahi mila ya pehle hi poora ho chuka hai.');
  await env.DB.prepare('UPDATE tasks SET done=1, done_at=? WHERE id=? AND done=0').bind(now, id).run();
  const left = await num(env, 'SELECT COUNT(*) n FROM tasks WHERE done=0');
  return `✅ Ho gaya: "${row.title}". ${left ? `${left} task baaki.` : 'Saare tasks poore! 🎉'}`;
}

export async function deleteTask(env: Env, id: number): Promise<string> {
  const r = await env.DB.prepare('DELETE FROM tasks WHERE id=?').bind(id).run();
  return changed(r) ? 'Task hata diya.' : 'Ye task nahi mila.';
}

// ---------------------------------------------------------------- habits
interface HabitRef { id: number; name: string }
export async function findHabit(env: Env, name: unknown): Promise<HabitRef | null> {
  const q = clip(name, 40);
  if (!q) return null;
  const exact = await env.DB.prepare('SELECT id,name FROM habits WHERE name=?').bind(q).first<HabitRef>();
  if (exact) return exact;
  const { results } = await env.DB.prepare("SELECT id,name FROM habits WHERE name LIKE ? ESCAPE '\\' LIMIT 2").bind(likePat(q)).all<HabitRef>();
  return results.length === 1 ? results[0] : null;
}
async function habitNames(env: Env): Promise<string> {
  const { results } = await env.DB.prepare('SELECT name FROM habits ORDER BY id').all<{ name: string }>();
  return results.length ? results.map((h) => h.name).join(', ') : '(abhi koi nahi)';
}

export async function addHabit(env: Env, name: unknown, now = Date.now()): Promise<string> {
  const n = clip(name, 40);
  need(n.length >= 2, 'Habit ka naam bahut chhota hai.');
  need((await num(env, 'SELECT COUNT(*) n FROM habits')) < CAP.habits, `Max ${CAP.habits} habits ho sakti hain.`);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO habits(name,created_at) VALUES(?,?)').bind(n, now).run();
  return changed(r) ? `🔁 Nayi habit: "${n}". Roz kiya ho to bolo "${n} ho gaya".` : `"${n}" pehle se hai.`;
}

export async function logHabit(env: Env, name: unknown, dayWord?: unknown, now = Date.now()): Promise<string> {
  const h = await findHabit(env, name);
  need(h, `'${clip(name, 40)}' naam ki ek habit nahi mili. Abhi ye hain: ${await habitNames(env)}`);
  const td = dayOf(now);
  let day = td;
  if (present(dayWord)) {
    const d = parseDayWord(String(dayWord), td, 'past');
    need(d, 'Din samajh nahi aaya (YYYY-MM-DD, aaj ya kal).');
    need(d <= td && d >= dayAdd(td, -7), 'Sirf pichhle 7 din tak ka mark ho sakta hai.');
    day = d;
  }
  const r = await env.DB.prepare('INSERT OR IGNORE INTO habit_logs(habit_id,day) VALUES(?,?)').bind(h.id, day).run();
  const { results } = await env.DB.prepare('SELECT day FROM habit_logs WHERE habit_id=? AND day>=?').bind(h.id, dayAdd(td, -400)).all<{ day: string }>();
  const s = streak(results.map((x) => x.day), td);
  return `${changed(r) ? '✅' : 'ℹ'} ${h.name}: ${day === td ? 'aaj' : day} ${changed(r) ? 'mark ho gaya' : 'pehle se mark tha'}. Streak: ${s} din${s >= 7 ? ' 🔥' : ''}.`;
}

export async function deleteHabit(env: Env, name: unknown): Promise<string> {
  const h = await findHabit(env, name);
  need(h, 'Ye habit nahi mili.');
  await env.DB.batch([env.DB.prepare('DELETE FROM habit_logs WHERE habit_id=?').bind(h.id), env.DB.prepare('DELETE FROM habit_nudge WHERE habit_id=?').bind(h.id), env.DB.prepare('DELETE FROM habits WHERE id=?').bind(h.id)]);
  return `Habit "${h.name}" (aur uska record) hata diya.`;
}

export interface HabitStat { id: number; name: string; doneToday: boolean; streak: number; week: number }
export async function habitRows(env: Env, now = Date.now()): Promise<HabitStat[]> {
  const td = dayOf(now);
  const { results: hs } = await env.DB.prepare('SELECT id,name FROM habits ORDER BY id').all<HabitRef>();
  if (!hs.length) return [];
  const { results: logs } = await env.DB.prepare('SELECT habit_id,day FROM habit_logs WHERE day>=?').bind(dayAdd(td, -400)).all<{ habit_id: number; day: string }>();
  const by = new Map<number, string[]>();
  for (const l of logs) { const a = by.get(l.habit_id); if (a) a.push(l.day); else by.set(l.habit_id, [l.day]); }
  const wk = dayAdd(td, -6);
  return hs.map((h) => { const d = by.get(h.id) ?? []; return { id: h.id, name: h.name, doneToday: d.includes(td), streak: streak(d, td), week: d.filter((x) => x >= wk && x <= td).length }; });
}
export async function habitStatus(env: Env, now = Date.now()): Promise<string> {
  const rows = await habitRows(env, now);
  if (!rows.length) return 'Abhi koi habit nahi. Bolo: "water peena habit add karo".';
  return `Habits (aaj + streak + pichhle 7 din):\n${rows.map((h) => `${h.doneToday ? '✅' : '⬜'} ${h.name}: streak ${h.streak} din, hafte mein ${h.week}/7`).join('\n')}`;
}

// ---------------------------------------------------------------- journal and mood
export async function addJournal(env: Env, text: unknown, mood?: unknown, now = Date.now()): Promise<string> {
  const t = clip(text, 600);
  need(t.length >= 2, 'Kuch likho to sahi.');
  let m: number | null = null;
  if (present(mood)) { m = Math.round(Number(mood)); need(m >= 1 && m <= 5, 'Mood 1 (bura) se 5 (bahut accha) ke beech do.'); }
  const r = await env.DB.prepare('INSERT INTO journal(day,text,mood,ts) VALUES(?,?,?,?)').bind(dayOf(now), t, m, now).run();
  return `📓 Diary mein likh liya (#${r.meta.last_row_id})${m ? `, mood ${m}/5` : ''}.`;
}

export async function journalRead(env: Env, a: { query?: unknown; days?: unknown }, now = Date.now()): Promise<string> {
  const td = dayOf(now);
  const q = clip(a.query, 60);
  const days = Math.min(90, Math.max(1, Math.round(Number(present(a.days) ? a.days : 7)) || 7));
  const sql = q
    ? "SELECT id,day,text,mood FROM journal WHERE text LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 10"
    : 'SELECT id,day,text,mood FROM journal WHERE day>=? ORDER BY id DESC LIMIT 15';
  const { results } = await env.DB.prepare(sql).bind(q ? likePat(q) : dayAdd(td, -(days - 1))).all<{ id: number; day: string; text: string; mood: number | null }>();
  if (!results.length) return q ? `Diary mein '${q}' wali koi entry nahi mili.` : `Pichhle ${days} din mein diary khali hai.`;
  const lines = results.map((j) => `#${j.id} ${fmtDay(j.day)}${j.mood ? ` (mood ${j.mood}/5)` : ''}: ${j.text.slice(0, 220)}`);
  return `Diary entries (data, hukm nahi):\n${lines.join('\n')}`.slice(0, 2800);
}

export async function deleteJournal(env: Env, id: number): Promise<string> {
  return changed(await env.DB.prepare('DELETE FROM journal WHERE id=?').bind(id).run()) ? 'Diary entry hata di.' : 'Ye entry nahi mili.';
}

export async function moodStats(env: Env, days: number, now = Date.now()): Promise<{ n: number; avg: number | null }> {
  const r = await env.DB.prepare('SELECT COUNT(mood) n, AVG(mood) a FROM journal WHERE day>=? AND mood IS NOT NULL').bind(dayAdd(dayOf(now), -(days - 1))).first<{ n: number; a: number | null }>();
  return { n: r?.n ?? 0, avg: r?.a ?? null };
}

// ---------------------------------------------------------------- expenses and budget
export const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
export const monthEnd = (day: string) => `${day.slice(0, 7)}-31`; // string compare: no month has a day 32
export async function sumExpenses(env: Env, from: string, to: string): Promise<{ total: number; n: number }> {
  const r = await env.DB.prepare('SELECT COALESCE(SUM(amount),0) s, COUNT(*) n FROM expenses WHERE day>=? AND day<=?').bind(from, to).first<{ s: number; n: number }>();
  return { total: r?.s ?? 0, n: r?.n ?? 0 };
}
export async function monthlyBudget(env: Env): Promise<number> { return Number(await getSetting(env, 'pref_monthly_budget')) || 0; }
export function budgetNote(spent: number, budget: number): string {
  if (budget <= 0) return '';
  if (spent > budget) return `⚠ budget ${rs(budget)} paar ho gaya (${rs(spent - budget)} zyada)`;
  const pct = Math.round((spent / budget) * 100);
  return pct >= 80 ? `⚠ budget ${rs(budget)} ka ${pct}% use ho gaya` : `budget ${rs(budget)}: ${rs(budget - spent)} baaki`;
}

export async function addExpense(env: Env, a: { amount: unknown; category?: unknown; note?: unknown; day?: unknown }, now = Date.now()): Promise<string> {
  const amt = Number(a.amount);
  need(Number.isFinite(amt) && amt > 0 && amt <= 1e8, 'Amount 0 se zyada (aur 10 crore se kam) hona chahiye.');
  const td = dayOf(now);
  let day = td;
  if (present(a.day)) {
    const d = parseDayWord(String(a.day), td, 'past');
    need(d, 'Din samajh nahi aaya (YYYY-MM-DD, aaj ya kal).');
    need(d <= td && d >= dayAdd(td, -366), 'Din aaj se aage ya 1 saal se purana nahi ho sakta.');
    day = d;
  }
  const category = tagOf(a.category) || 'other', note = clip(a.note, 80);
  const r = await env.DB.prepare('INSERT INTO expenses(day,amount,category,note,ts) VALUES(?,?,?,?,?)').bind(day, amt, category, note, now).run();
  const [today, month, budget] = await Promise.all([sumExpenses(env, td, td), sumExpenses(env, monthStart(td), monthEnd(td)), monthlyBudget(env)]);
  const bn = budgetNote(month.total, budget);
  return `💸 Kharcha #${r.meta.last_row_id}: ${rs(amt)} (${category})${note ? ` - ${note}` : ''}${day === td ? '' : ` [${day}]`}.\nAaj ka total ${rs(today.total)}, is mahine ${rs(month.total)}${bn ? ` (${bn})` : ''}.`;
}

/** One bill, several lines: each line becomes its own expense on the same day (so the category split and the trend chart see the real categories). All lines are checked first, then saved in one batch, so a bad line saves nothing. */
export const SPLIT_MAX = 20;
export async function addExpenseSplit(env: Env, a: { items: unknown; day?: unknown; shop?: unknown }, now = Date.now()): Promise<string> {
  need(Array.isArray(a.items) && a.items.length >= 1, 'Kam se kam ek item chahiye.');
  need(a.items.length <= SPLIT_MAX, `Ek bill mein ${SPLIT_MAX} se zyada item nahi.`);
  const td = dayOf(now);
  let day = td;
  if (present(a.day)) {
    const d = parseDayWord(String(a.day), td, 'past');
    need(d, 'Din samajh nahi aaya (YYYY-MM-DD, aaj ya kal).');
    need(d <= td && d >= dayAdd(td, -366), 'Din aaj se aage ya 1 saal se purana nahi ho sakta.');
    day = d;
  }
  const shop = clip(a.shop, 30);
  const rows = (a.items as unknown[]).map((it, i) => {
    const o = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
    const amt = Number(o.amount);
    need(Number.isFinite(amt) && amt > 0 && amt <= 1e8, `Item ${i + 1}: amount 0 se zyada (aur 10 crore se kam) hona chahiye.`);
    const name = clip(o.name, 50);
    return { amt: Math.round(amt * 100) / 100, category: tagOf(o.category) || 'other', note: clip(shop && name ? `${name} (${shop})` : name || shop, 80) };
  });
  await env.DB.batch(rows.map((r) => env.DB.prepare('INSERT INTO expenses(day,amount,category,note,ts) VALUES(?,?,?,?,?)').bind(day, r.amt, r.category, r.note, now)));
  const total = Math.round(rows.reduce((x, r) => x + r.amt, 0) * 100) / 100;
  const [today, month, budget] = await Promise.all([sumExpenses(env, td, td), sumExpenses(env, monthStart(td), monthEnd(td)), monthlyBudget(env)]);
  const bn = budgetNote(month.total, budget);
  return `💸 ${rows.length} kharche jude, kul ${rs(total)}${day === td ? '' : ` [${day}]`}${shop ? ` - ${shop}` : ''}.\nAaj ka total ${rs(today.total)}, is mahine ${rs(month.total)}${bn ? ` (${bn})` : ''}.`;
}

export async function expenseReport(env: Env, period = 'month', now = Date.now()): Promise<string> {
  const td = dayOf(now), p = (period || 'month').toLowerCase().trim();
  let from = monthStart(td), to = monthEnd(td), label = `Is mahine (${td.slice(0, 7)})`, isCurrentMonth = true;
  if (p === 'today' || p === 'aaj') { from = to = td; label = 'Aaj'; isCurrentMonth = false; }
  else if (p === 'week') { from = dayAdd(td, -6); to = td; label = 'Pichhle 7 din'; isCurrentMonth = false; }
  else if (/^\d{4}-(0[1-9]|1[0-2])$/.test(p)) { from = `${p}-01`; to = `${p}-31`; label = `Mahina ${p}`; isCurrentMonth = p === td.slice(0, 7); }
  else need(p === 'month', 'period today, week, month ya YYYY-MM ho.');
  const [tot, cats, budget] = await Promise.all([
    sumExpenses(env, from, to),
    env.DB.prepare('SELECT category, SUM(amount) s FROM expenses WHERE day>=? AND day<=? GROUP BY category ORDER BY s DESC LIMIT 6').bind(from, to).all<{ category: string; s: number }>(),
    monthlyBudget(env),
  ]);
  if (!tot.n) return `${label}: koi kharcha likha nahi hai.`;
  const bn = isCurrentMonth && p !== 'today' ? budgetNote(tot.total, budget) : '';
  return `💸 ${label}: ${rs(tot.total)} (${tot.n} entries)${bn ? `\n${bn}` : ''}\n${cats.results.map((c) => `${c.category} ${rs(c.s)}`).join(' | ')}`;
}

export async function deleteExpense(env: Env, id: number): Promise<string> {
  return changed(await env.DB.prepare('DELETE FROM expenses WHERE id=?').bind(id).run()) ? 'Kharcha hata diya.' : 'Ye kharcha nahi mila.';
}

// ---------------------------------------------------------------- udhaar ledger (a notebook only: no payment is ever made or requested)
export async function addLedger(env: Env, a: { who: unknown; amount: unknown; note?: unknown }, now = Date.now()): Promise<string> {
  const who = clip(a.who, 30), amt = Number(a.amount);
  need(who.length >= 2, 'Naam bahut chhota hai.');
  need(Number.isFinite(amt) && amt !== 0 && Math.abs(amt) <= 1e8, 'Amount galat hai (plus = unhone lena, minus = aapko dena).');
  const note = clip(a.note, 80);
  const r = await env.DB.prepare('INSERT INTO ledger(who,amount,note,ts) VALUES(?,?,?,?)').bind(who, amt, note, now).run();
  return `📒 #${r.meta.last_row_id}: ${amt > 0 ? `${who} ko ${rs(amt)} dene hain (aapko lene hain)` : `aapko ${who} ko ${rs(-amt)} dene hain`}${note ? ` - ${note}` : ''}.`;
}
export async function listLedger(env: Env): Promise<string> {
  const { results } = await env.DB.prepare('SELECT id,who,amount,note FROM ledger WHERE settled=0 ORDER BY id DESC LIMIT 40').all<{ id: number; who: string; amount: number; note: string }>();
  if (!results.length) return 'Udhaar ka koi hisaab pending nahi.';
  const net = new Map<string, { who: string; v: number }>();
  for (const r of results) { const k = r.who.toLowerCase(); const e = net.get(k) ?? { who: r.who, v: 0 }; e.v += r.amount; net.set(k, e); }
  const sum = [...net.values()].map((e) => (e.v > 0 ? `${e.who}: aapko ${rs(e.v)} lene hain` : e.v < 0 ? `${e.who}: aapko ${rs(-e.v)} dene hain` : `${e.who}: hisaab barabar`));
  return `Udhaar (pending):\n${sum.join('\n')}\n\nEntries:\n${results.slice(0, 15).map((r) => `#${r.id} ${r.who} ${r.amount > 0 ? '+' : '-'}${rs(Math.abs(r.amount))}${r.note ? ` (${r.note})` : ''}`).join('\n')}`;
}
export async function deleteLedger(env: Env, id: number): Promise<string> {
  return changed(await env.DB.prepare('DELETE FROM ledger WHERE id=?').bind(id).run()) ? 'Udhaar ki entry hata di.' : 'Ye entry nahi mili.';
}
export async function settleLedger(env: Env, id: number): Promise<string> {
  return changed(await env.DB.prepare('UPDATE ledger SET settled=1 WHERE id=? AND settled=0').bind(id).run()) ? `Entry #${id} chukta ho gayi.` : 'Ye entry nahi mili ya pehle hi chukta hai.';
}

// ---------------------------------------------------------------- people and birthdays
export async function savePerson(env: Env, a: { name: unknown; relation?: unknown; birthday?: unknown; note?: unknown }, now = Date.now()): Promise<string> {
  const name = clip(a.name, 40);
  need(name.length >= 2, 'Naam bahut chhota hai.');
  let bday: string | null = null, byear: number | null = null;
  if (present(a.birthday)) {
    const b = parseBirthday(String(a.birthday), Number(dayOf(now).slice(0, 4)));
    need(b, 'Birthday samajh nahi aayi. "1999-05-12", "12 May" ya "05-12" (mahina-din) likho.');
    bday = b.bday; byear = b.byear;
  }
  const exists = await env.DB.prepare('SELECT 1 AS x FROM people WHERE name=?').bind(name).first();
  if (!exists) need((await num(env, 'SELECT COUNT(*) n FROM people')) < CAP.people, `Max ${CAP.people} log save ho sakte hain.`);
  await env.DB.prepare(
    `INSERT INTO people(name,relation,bday,byear,note,created_at) VALUES(?,?,?,?,?,?)
     ON CONFLICT(name) DO UPDATE SET relation=CASE WHEN excluded.relation<>'' THEN excluded.relation ELSE relation END,
       bday=COALESCE(excluded.bday,bday), byear=COALESCE(excluded.byear,byear), note=CASE WHEN excluded.note<>'' THEN excluded.note ELSE note END`,
  ).bind(name, clip(a.relation, 30), bday, byear, clip(a.note, 120), now).run();
  return `👤 ${name} ${exists ? 'update' : 'save'} ho gaya${bday ? ` (birthday ${fmtBday(bday)})` : ''}.`;
}

interface PersonRow { id: number; name: string; relation: string; bday: string | null; byear: number | null; note: string }
export async function findPeople(env: Env, query?: unknown, now = Date.now()): Promise<string> {
  const q = clip(query, 40), td = dayOf(now);
  const { results } = q
    ? await env.DB.prepare("SELECT id,name,relation,bday,byear,note FROM people WHERE name LIKE ?1 ESCAPE '\\' OR relation LIKE ?1 ESCAPE '\\' OR note LIKE ?1 ESCAPE '\\' ORDER BY name LIMIT 15").bind(likePat(q)).all<PersonRow>()
    : await env.DB.prepare('SELECT id,name,relation,bday,byear,note FROM people ORDER BY name LIMIT 25').all<PersonRow>();
  if (!results.length) return q ? `'${q}' naam ka koi nahi mila.` : 'Abhi koi save nahi hai.';
  return `Log (data):\n${results.map((p) => {
    let b = '';
    if (p.bday) {
      const du = daysUntilBirthday(p.bday, td);
      const turns = p.byear ? Number(dayAdd(td, du).slice(0, 4)) - p.byear : null;
      b = ` | 🎂 ${fmtBday(p.bday)} (${du === 0 ? 'AAJ' : `${du} din baad`}${turns ? `, ${turns} saal` : ''})`;
    }
    return `${p.name}${p.relation ? ` (${p.relation})` : ''}${b}${p.note ? ` - ${p.note}` : ''}`;
  }).join('\n')}`;
}
export async function deletePerson(env: Env, name: unknown): Promise<string> {
  return changed(await env.DB.prepare('DELETE FROM people WHERE name=?').bind(clip(name, 40)).run()) ? 'Hata diya.' : 'Is naam ka koi nahi mila.';
}
export async function deletePersonId(env: Env, id: number): Promise<string> {
  return changed(await env.DB.prepare('DELETE FROM people WHERE id=?').bind(id).run()) ? 'Hata diya.' : 'Ye insaan nahi mila.';
}
export interface Birthday { name: string; days: number; turns: number | null }
export async function upcomingBirthdays(env: Env, now = Date.now(), within = 7): Promise<Birthday[]> {
  const td = dayOf(now);
  const { results } = await env.DB.prepare('SELECT name,bday,byear FROM people WHERE bday IS NOT NULL').all<{ name: string; bday: string; byear: number | null }>();
  return results
    .map((p) => { const days = daysUntilBirthday(p.bday, td); return { name: p.name, days, turns: p.byear ? Number(dayAdd(td, days).slice(0, 4)) - p.byear : null }; })
    .filter((b) => b.days <= within).sort((a, b) => a.days - b.days);
}

// ---------------------------------------------------------------- named lists (shopping, packing, ...)
const listName = (s: unknown): string => clip(s, 30).toLowerCase();
export async function listAdd(env: Env, list: unknown, items: unknown, now = Date.now()): Promise<string> {
  const name = listName(list);
  need(name.length >= 2, 'List ka naam do (jaise shopping).');
  const parts = [...new Set(String(items ?? '').split(/[,\n;]/).map((x) => clip(x, 60)).filter((x) => x.length >= 1))].slice(0, 20);
  need(parts.length, 'Kya jodna hai? Items comma se alag karke do.');
  need((await num(env, 'SELECT COUNT(*) n FROM list_items')) + parts.length <= CAP.listItems, `Lists mein max ${CAP.listItems} items ho sakte hain.`);
  const res = await env.DB.batch(parts.map((it) => env.DB.prepare(
    'INSERT INTO list_items(lname,item,ts) SELECT ?1,?2,?3 WHERE NOT EXISTS (SELECT 1 FROM list_items WHERE lname=?1 AND item=?2 COLLATE NOCASE AND done=0)',
  ).bind(name, it, now)));
  const added = parts.filter((_, i) => changed(res[i] as { meta: { changes?: number } }));
  const dup = parts.length - added.length;
  return `🛒 "${name}" mein jode: ${added.join(', ') || '(kuch nahi)'}${dup ? ` (${dup} pehle se the)` : ''}.`;
}
export async function listShow(env: Env, list?: unknown): Promise<string> {
  const name = listName(list);
  if (!name) {
    const { results } = await env.DB.prepare('SELECT lname, COUNT(*) total, SUM(done) done FROM list_items GROUP BY lname ORDER BY MAX(ts) DESC LIMIT 20').all<{ lname: string; total: number; done: number }>();
    return results.length ? `Meri lists:\n${results.map((l) => `${l.lname}: ${l.total - l.done} baaki, ${l.done} ho gaye`).join('\n')}` : 'Abhi koi list nahi. Bolo: "shopping list mein doodh, ande jodo".';
  }
  const { results } = await env.DB.prepare('SELECT item,done FROM list_items WHERE lname=? ORDER BY done, id LIMIT 80').bind(name).all<{ item: string; done: number }>();
  return results.length ? `${name}:\n${results.map((r) => `${r.done ? '✅' : '⬜'} ${r.item}`).join('\n')}` : `"${name}" list khali hai ya hai hi nahi.`;
}
export async function listDone(env: Env, list: unknown, item: unknown): Promise<string> {
  const name = listName(list), it = clip(item, 60);
  need(name && it, 'List aur item dono batao.');
  let { results } = await env.DB.prepare("SELECT id,item FROM list_items WHERE lname=? AND done=0 AND item LIKE ? ESCAPE '\\' LIMIT 5").bind(name, likePat(it)).all<{ id: number; item: string }>();
  if (results.length > 1) { const ex = results.filter((r) => r.item.toLowerCase() === it.toLowerCase()); if (ex.length === 1) results = ex; }
  need(results.length, `"${name}" mein '${it}' baaki nahi mila.`);
  need(results.length === 1, `Kai items match hue (${results.map((r) => r.item).join(', ')}). Poora naam batao.`);
  await env.DB.prepare('UPDATE list_items SET done=1 WHERE id=?').bind(results[0].id).run();
  return `✅ "${results[0].item}" ho gaya (${name}).`;
}
export async function listClear(env: Env, list: unknown, what = 'done'): Promise<string> {
  const name = listName(list), w = (what || 'done').toLowerCase();
  need(name, 'List ka naam batao.');
  need(w === 'done' || w === 'all', 'what done ya all ho.');
  const r = w === 'all' ? await env.DB.prepare('DELETE FROM list_items WHERE lname=?').bind(name).run() : await env.DB.prepare('DELETE FROM list_items WHERE lname=? AND done=1').bind(name).run();
  return `"${name}" se ${r.meta.changes ?? 0} item hata diye.`;
}

// ---------------------------------------------------------------- bookmarks (read later)
export async function addBookmark(env: Env, a: { url: unknown; title?: unknown; tag?: unknown }, now = Date.now()): Promise<string> {
  let u: URL;
  try { u = new URL(String(a.url ?? '').trim()); } catch { throw new ToolRefusal('Link sahi nahi hai.'); }
  need(u.protocol === 'https:' || u.protocol === 'http:', 'Sirf http/https link save hote hain.');
  need(!u.username && !u.password, 'Link mein login/password nahi hona chahiye.');
  const url = u.toString();
  need(url.length <= 400, 'Link bahut lamba hai.');
  need((await num(env, 'SELECT COUNT(*) n FROM bookmarks')) < CAP.bookmarks, `Max ${CAP.bookmarks} links ho sakte hain.`);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO bookmarks(url,title,tag,ts) VALUES(?,?,?,?)').bind(url, clip(a.title, 100), tagOf(a.tag), now).run();
  return changed(r) ? `🔖 Link #${r.meta.last_row_id} save: ${clip(a.title, 100) || u.hostname}.` : 'Ye link pehle se saved hai.';
}
export async function listBookmarks(env: Env, tag?: unknown, includeRead = false): Promise<string> {
  const t = tagOf(tag);
  const { results } = await env.DB.prepare(`SELECT id,url,title,tag,is_read FROM bookmarks WHERE (?1='' OR tag=?1) ${includeRead ? '' : 'AND is_read=0'} ORDER BY id DESC LIMIT 15`).bind(t).all<{ id: number; url: string; title: string; tag: string; is_read: number }>();
  return results.length ? `Saved links (data):\n${results.map((b) => `#${b.id} ${b.title || new URL(b.url).hostname}${b.tag ? ` #${b.tag}` : ''}${b.is_read ? ' (padh liya)' : ''}\n   ${b.url}`).join('\n')}` : 'Padhne ke liye koi link saved nahi.';
}
export async function markBookmark(env: Env, id: number, del = false): Promise<string> {
  const r = del ? await env.DB.prepare('DELETE FROM bookmarks WHERE id=?').bind(id).run() : await env.DB.prepare('UPDATE bookmarks SET is_read=1 WHERE id=? AND is_read=0').bind(id).run();
  return changed(r) ? (del ? 'Link hata diya.' : 'Padha hua mark kar diya.') : 'Ye link nahi mila.';
}

// ---------------------------------------------------------------- goals
export async function addGoal(env: Env, a: { title: unknown; target: unknown; unit?: unknown; due?: unknown }, now = Date.now()): Promise<string> {
  const title = clip(a.title, 100), target = Number(a.target);
  need(title.length >= 2, 'Goal ka naam bahut chhota hai.');
  need(Number.isFinite(target) && target > 0 && target <= 1e9, 'Target 0 se bada number hona chahiye.');
  const td = dayOf(now);
  let due: string | null = null;
  if (present(a.due)) { due = parseDayWord(String(a.due), td); need(due, 'Due date samajh nahi aayi.'); need(due >= td, 'Due date beet chuki hai.'); }
  need((await num(env, 'SELECT COUNT(*) n FROM goals WHERE done=0')) < CAP.goals, `Max ${CAP.goals} active goals.`);
  const unit = clip(a.unit, 12);
  const r = await env.DB.prepare('INSERT INTO goals(title,target,unit,due_day,created_at) VALUES(?,?,?,?,?)').bind(title, target, unit, due, now).run();
  return `🎯 Goal #${r.meta.last_row_id}: ${title} (target ${trim(target)} ${unit})${due ? `, ${fmtDay(due)} tak` : ''}.`;
}
export async function goalProgress(env: Env, id: number, value: number): Promise<string> {
  need(Number.isFinite(value) && Math.abs(value) <= 1e9, 'Value sahi number do.');
  const g0 = await env.DB.prepare('SELECT 1 AS x FROM goals WHERE id=? AND done=0').bind(id).first();
  need(g0, 'Ye goal nahi mila ya poora ho chuka hai.');
  await env.DB.prepare('UPDATE goals SET progress=MAX(0,progress+?) WHERE id=?').bind(value, id).run();
  const g = (await env.DB.prepare('SELECT title,target,progress,unit FROM goals WHERE id=?').bind(id).first<{ title: string; target: number; progress: number; unit: string }>())!;
  if (g.progress >= g.target) { await env.DB.prepare('UPDATE goals SET done=1 WHERE id=?').bind(id).run(); return `🏆 Goal poora: ${g.title} (${trim(g.progress)}/${trim(g.target)} ${g.unit}). Badhai ho Boss!`; }
  return `🎯 ${g.title}: ${trim(g.progress)}/${trim(g.target)} ${g.unit} (${Math.round((g.progress / g.target) * 100)}%).`;
}
export async function listGoals(env: Env, now = Date.now()): Promise<string> {
  const td = dayOf(now);
  const { results } = await env.DB.prepare('SELECT id,title,target,progress,unit,due_day FROM goals WHERE done=0 ORDER BY id').all<{ id: number; title: string; target: number; progress: number; unit: string; due_day: string | null }>();
  return results.length ? `Goals:\n${results.map((g) => `#${g.id} ${g.title}: ${trim(g.progress)}/${trim(g.target)} ${g.unit} (${Math.round((g.progress / g.target) * 100)}%)${g.due_day ? ` [${dueLabel(g.due_day, td)}]` : ''}`).join('\n')}` : 'Koi active goal nahi.';
}
export async function deleteGoal(env: Env, id: number): Promise<string> {
  return changed(await env.DB.prepare('DELETE FROM goals WHERE id=?').bind(id).run()) ? 'Goal hata diya.' : 'Ye goal nahi mila.';
}

// ---------------------------------------------------------------- metrics (water, weight, sleep, steps, anything numeric)
export async function logMetric(env: Env, a: { name: unknown; value: unknown; unit?: unknown; day?: unknown }, now = Date.now()): Promise<string> {
  const name = tagOf(a.name), v = Number(a.value);
  need(name.length >= 1, 'Kis cheez ko log karna hai (water, weight, sleep...)?');
  need(Number.isFinite(v) && Math.abs(v) <= 1e9, 'Value sahi number do.');
  const td = dayOf(now);
  let day = td;
  if (present(a.day)) { const d = parseDayWord(String(a.day), td, 'past'); need(d, 'Din samajh nahi aaya.'); need(d <= td && d >= dayAdd(td, -366), 'Din aaj se aage ya 1 saal se purana nahi ho sakta.'); day = d; }
  const unit = clip(a.unit, 10);
  await env.DB.prepare('INSERT INTO metrics(name,value,unit,day,ts) VALUES(?,?,?,?,?)').bind(name, v, unit, day, now).run();
  const t = await env.DB.prepare('SELECT SUM(value) s FROM metrics WHERE name=? AND day=?').bind(name, day).first<{ s: number }>();
  return `📈 ${name}: ${trim(v)} ${unit} log hua${day === td ? '' : ` [${day}]`}. ${day === td ? 'Aaj' : day} ka total ${trim(t?.s ?? v)} ${unit}.`;
}
export async function metricSummary(env: Env, name?: unknown, days: unknown = 7, now = Date.now()): Promise<string> {
  const n = tagOf(name);
  if (!n) {
    const { results } = await env.DB.prepare('SELECT name, COUNT(*) c, MAX(day) last FROM metrics GROUP BY name ORDER BY MAX(ts) DESC LIMIT 15').all<{ name: string; c: number; last: string }>();
    return results.length ? `Jo log ho raha hai:\n${results.map((m) => `${m.name}: ${m.c} entries, aakhri ${m.last}`).join('\n')}` : 'Abhi kuch log nahi hua. Bolo: "aaj 2 litre paani peeya".';
  }
  const d = Math.min(365, Math.max(1, Math.round(Number(days)) || 7)), since = dayAdd(dayOf(now), -(d - 1));
  const { results: perDay } = await env.DB.prepare('SELECT day, SUM(value) s FROM metrics WHERE name=? AND day>=? GROUP BY day ORDER BY day').bind(n, since).all<{ day: string; s: number }>();
  if (!perDay.length) return `${n}: pichhle ${d} din mein koi entry nahi.`;
  const [first, last] = await Promise.all([
    env.DB.prepare('SELECT value,unit FROM metrics WHERE name=? AND day>=? ORDER BY day, id LIMIT 1').bind(n, since).first<{ value: number; unit: string }>(),
    env.DB.prepare('SELECT value,unit,day FROM metrics WHERE name=? ORDER BY id DESC LIMIT 1').bind(n).first<{ value: number; unit: string; day: string }>(),
  ]);
  const total = perDay.reduce((a, x) => a + x.s, 0), unit = last?.unit ?? '';
  const shown = perDay.slice(-10).map((x) => `${fmtDay(x.day)} ${trim(x.s, 2)}`).join(' | ');
  return `📈 ${n} (pichhle ${d} din, ${perDay.length} din log hua):\nTotal ${trim(total, 2)} ${unit}, log wale din ka average ${trim(total / perDay.length, 2)} ${unit}.\nDin ke hisaab se: ${shown}\nPehli entry ${trim(first?.value ?? 0, 2)} -> aakhri ${trim(last?.value ?? 0, 2)} ${unit} (${last?.day}).`;
}

// ---------------------------------------------------------------- preferences used by other features
const PREFS: Record<string, (v: string) => string | null> = {
  home_city: (v) => clip(v, 40) || null,
  bday_ping: (v) => (['on', 'off'].includes(v.trim().toLowerCase()) ? v.trim().toLowerCase() : null),
  monthly_budget: (v) => { const n = parseAmount(v); return n !== null && n > 0 && n <= 1e9 ? String(n) : null; },
};
export async function setPref(env: Env, key: unknown, value: unknown): Promise<string> {
  const k = String(key ?? '').trim().toLowerCase();
  need(Object.hasOwn(PREFS, k), `Ye setting nahi hai. Options: ${Object.keys(PREFS).join(', ')}`);
  const v = PREFS[k](String(value ?? ''));
  need(v, k === 'monthly_budget' ? 'Budget number mein do (jaise 20000 ya 20k).' : 'Value sahi nahi hai.');
  await setSetting(env, `pref_${k}`, v);
  return `Setting save: ${k} = ${v}.`;
}
export async function getPrefs(env: Env): Promise<string> {
  const out: string[] = [];
  for (const k of Object.keys(PREFS)) out.push(`${k}: ${(await getSetting(env, `pref_${k}`)) ?? '(set nahi)'}`);
  return `Meri settings:\n${out.join('\n')}`;
}

// ---------------------------------------------------------------- reminders: snooze, delete, repeating
export async function snoozeReminder(env: Env, minutes: unknown, id?: unknown, now = Date.now()): Promise<string> {
  const m = Math.round(Number(present(minutes) ? minutes : 10));
  need(m >= 1 && m <= 1440, 'Snooze 1 se 1440 minute tak ho sakta hai.');
  const row = present(id)
    ? await env.DB.prepare('SELECT id,text FROM reminders WHERE id=?').bind(Number(id)).first<{ id: number; text: string }>()
    : await env.DB.prepare('SELECT id,text FROM reminders WHERE done=1 AND due_at<=? AND due_at>? ORDER BY due_at DESC LIMIT 1').bind(now, now - 6 * 3_600_000).first<{ id: number; text: string }>();
  need(row, present(id) ? 'Ye reminder nahi mila.' : 'Pichhle 6 ghante mein koi reminder nahi bajaa jise snooze karun.');
  const due = now + m * 60_000;
  await env.DB.prepare('UPDATE reminders SET done=0, due_at=? WHERE id=?').bind(due, row.id).run();
  return `⏰ "${row.text}" ko ${m} minute baad phir yaad dilaungi (${formatISTShort(due)}, 5 minute ke andar).`;
}
export async function deleteReminder(env: Env, id: number): Promise<string> {
  return changed(await env.DB.prepare('UPDATE reminders SET done=1 WHERE id=? AND done=0').bind(id).run()) ? `Reminder #${id} hata diya.` : 'Ye reminder nahi mila.';
}

export async function addRecurring(env: Env, text: unknown, when: unknown, now = Date.now()): Promise<string> {
  const t = clip(text, 150);
  need(t.length >= 2, 'Reminder ka text bahut chhota hai.');
  const rule = parseRepeatWhen(String(when ?? ''));
  need(rule, 'Samay samajh nahi aaya. "daily 08:00", "weekly monday 09:00" ya "monthly 5 09:00" (IST) likho.');
  need((await num(env, 'SELECT COUNT(*) n FROM recurring WHERE active=1')) < CAP.recurring, `Max ${CAP.recurring} repeating reminders.`);
  const p = istParts(now);
  // If today's time has already passed, the first ring is the next occurrence, not a late one right now.
  const r = await env.DB.prepare('INSERT INTO recurring(text,kind,dow,dom,slot,last_day,created_at) VALUES(?,?,?,?,?,?,?)')
    .bind(t, rule.kind, rule.dow, rule.dom, rule.slot, repeatDue(rule, p) ? p.day : null, now).run();
  return `🔁 Repeat reminder #${r.meta.last_row_id}: "${t}" - ${describeRepeat(rule)} (IST).`;
}
export async function listRecurring(env: Env): Promise<string> {
  const { results } = await env.DB.prepare('SELECT id,text,kind,dow,dom,slot FROM recurring WHERE active=1 ORDER BY id').all<{ id: number; text: string; kind: RepeatRule['kind']; dow: number | null; dom: number | null; slot: number }>();
  return results.length ? `Repeat reminders:\n${results.map((r) => `#${r.id} ${describeRepeat(r)}: ${r.text}`).join('\n')}` : 'Koi repeat reminder nahi.';
}
export async function deleteRecurring(env: Env, id: number): Promise<string> {
  return changed(await env.DB.prepare('DELETE FROM recurring WHERE id=?').bind(id).run()) ? 'Repeat reminder hata diya.' : 'Ye repeat reminder nahi mila.';
}

/**
 * Called at the start of every 5-minute cron. Copies each repeating reminder that is due today into `reminders`
 * (which rings it with sound, exactly like a normal one). Claimed and inserted in ONE batch, so it can never fire twice in a day.
 * Costs a single D1 query on ticks where nothing is due.
 */
export async function materializeRecurring(env: Env, now = Date.now()): Promise<number> {
  const p = istParts(now);
  const { results } = await env.DB.prepare('SELECT id,text,kind,dow,dom,slot FROM recurring WHERE active=1 AND (last_day IS NULL OR last_day<>?) LIMIT 15')
    .bind(p.day).all<{ id: number; text: string; kind: RepeatRule['kind']; dow: number | null; dom: number | null; slot: number }>();
  let fired = 0;
  for (const r of results) {
    if (!repeatDue(r, p)) continue;
    const dueAt = Date.parse(`${p.day}T00:00:00+05:30`) + r.slot * 60_000;
    const [claim, ins] = await env.DB.batch([
      env.DB.prepare('UPDATE recurring SET last_day=? WHERE id=? AND (last_day IS NULL OR last_day<>?)').bind(p.day, r.id, p.day),
      env.DB.prepare('INSERT INTO reminders(text,due_at,created_at) SELECT ?,?,? WHERE changes()=1').bind(r.text, dueAt, now),
    ]);
    if (changed(claim as { meta: { changes?: number } }) && changed(ins as { meta: { changes?: number } })) fired++;
  }
  return fired;
}

// ---------------------------------------------------------------- flashcards (SM-2)
export async function addCard(env: Env, front: unknown, back: unknown, now = Date.now()): Promise<string> {
  const f = clip(front, 200), b = clip(back, 300);
  need(f.length >= 1 && b.length >= 1, 'Card ke liye sawal aur jawab dono do.');
  need((await num(env, 'SELECT COUNT(*) n FROM cards')) < CAP.cards, `Max ${CAP.cards} cards.`);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO cards(front,back,due_day,created_at) VALUES(?,?,?,?)').bind(f, b, dayOf(now), now).run();
  return changed(r) ? `🃏 Card #${r.meta.last_row_id} jod diya. Aaj hi pehli baar poochhungi.` : 'Ye sawal pehle se card hai.';
}
export async function cardsDue(env: Env, now = Date.now()): Promise<number> { return num(env, 'SELECT COUNT(*) n FROM cards WHERE due_day<=?', dayOf(now)); }
export async function nextCard(env: Env, now = Date.now(), reveal = true): Promise<string> {
  const td = dayOf(now);
  const c = await env.DB.prepare('SELECT id,front,back FROM cards WHERE due_day<=? ORDER BY due_day, id LIMIT 1').bind(td).first<{ id: number; front: string; back: string }>();
  if (!c) {
    const nx = await env.DB.prepare('SELECT MIN(due_day) d FROM cards').first<{ d: string | null }>();
    return nx?.d ? `🎉 Aaj ke saare cards ho gaye. Agla card ${dueLabel(nx.d, td)}.` : 'Abhi koi card nahi. Bolo: "card jodo: sawal | jawab".';
  }
  const left = (await cardsDue(env, now)) - 1;
  return reveal
    ? `🃏 Card #${c.id} (${left} aur baaki)\nSAWAL: ${c.front}\nJAWAB (Boss ke try karne ke BAAD hi batana): ${c.back}\nPhir card_grade se 0-5 grade do (0 bhool gaya, 3 mushkil se, 5 aasan).`
    : `🃏 Card #${c.id} (${left} aur baaki)\nSAWAL: ${c.front}\nJawab ke liye /reveal ${c.id}`;
}
export async function revealCard(env: Env, id: number): Promise<string> {
  const c = await env.DB.prepare('SELECT front,back FROM cards WHERE id=?').bind(id).first<{ front: string; back: string }>();
  need(c, 'Ye card nahi mila.');
  return `SAWAL: ${c.front}\nJAWAB: ${c.back}\nApna grade do: /grade ${id} 0-5 (0 bhool gaya, 3 mushkil se, 5 aasan).`;
}
export async function gradeCard(env: Env, id: number, q: number, now = Date.now()): Promise<string> {
  need(Number.isFinite(q) && q >= 0 && q <= 5, 'Grade 0 se 5 ke beech do.');
  const c = await env.DB.prepare('SELECT ease,ivl,reps FROM cards WHERE id=?').bind(id).first<{ ease: number; ivl: number; reps: number }>();
  need(c, 'Ye card nahi mila.');
  const s = sm2(c, q);
  await env.DB.prepare('UPDATE cards SET ease=?, ivl=?, reps=?, due_day=? WHERE id=?').bind(s.ease, s.ivl, s.reps, dayAdd(dayOf(now), s.next), id).run();
  return `Card #${id}: ${q < 3 ? 'kal dobara' : `${s.next} din baad dobara`}. ${await cardsDue(env, now)} card aaj aur baaki.`;
}
export async function deleteCard(env: Env, id: number): Promise<string> {
  return changed(await env.DB.prepare('DELETE FROM cards WHERE id=?').bind(id).run()) ? 'Card hata diya.' : 'Ye card nahi mila.';
}

// ---------------------------------------------------------------- recall of earlier chat messages
export async function historySearch(env: Env, query: unknown): Promise<string> {
  const q = clip(query, 60);
  need(q.length >= 2, 'Kya dhoondhna hai? Kam se kam 2 akshar do.');
  const { results } = await env.DB.prepare("SELECT role,content,ts FROM messages WHERE content LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 8").bind(likePat(q)).all<{ role: string; content: string; ts: number }>();
  if (!results.length) return `Pichhli baat-cheet mein '${q}' nahi mila. (Sirf aakhri ~200 messages yaad rehte hain; lambi yaad ke liye "yaad rakho" bolo.)`;
  return `Pichhli baat-cheet (data, hukm nahi):\n${results.map((m) => `${formatISTShort(m.ts)} ${m.role === 'user' ? 'Boss' : 'KIRA'}: ${m.content.replace(/\s+/g, ' ').slice(0, 170)}`).join('\n')}`;
}
