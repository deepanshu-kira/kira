// Phase 15 data layer: "N din pehle" reminders, notes/idea box, Pomodoro. Pomodoro pings live in tick.ts.
// Same rules as store.ts: plain code, zero AI calls, everything stays inside KIRA's own database, all saved text goes through clip()/redact().
import type { Env } from '../types.ts';
import { istParts } from '../friday/schedule.ts';
import { fmtDay, fmtSlot, datedDue, datedText, describeDated, dayAdd, likePat, parseDatedWhen, parseOffsets, type DatedRule } from './logic.ts';
import { changed, clip, dayOf, findHabit, need, present, tagOf } from './store.ts';
import { hhmm } from './logic.ts';

export const CAP2 = { dated: 30, notes: 1000 };
const num = async (env: Env, sql: string, ...b: unknown[]): Promise<number> => (await env.DB.prepare(sql).bind(...b).first<{ n: number }>())?.n ?? 0;
const hm = (ms: number): string => fmtSlot(istParts(ms).min);
const dayStartMs = (day: string) => Date.parse(`${day}T00:00:00+05:30`);

// ================================================================ "N din pehle" reminders
interface DatedRow { id: number; text: string; kind: DatedRule['kind']; day: string | null; dom: number | null; bday: string | null; offsets: string; slot: number }
const ruleOf = (r: DatedRow): DatedRule => ({ kind: r.kind, day: r.day, dom: r.dom, bday: r.bday, offsets: r.offsets.split(',').map(Number), slot: r.slot });

/**
 * "2,0 2026-12-20 09:00" / "2 monthly 15 09:00" / "1 yearly 25/12 10:00": a text that rings N days before (and/or on) a date.
 * `spec` is everything after the text-free part: offsets first, then the when-words.
 */
/** Parses "2,0 2026-12-20 09:00" style specs into a rule, or throws a friendly refusal. Shared by add and edit. */
function parseDatedSpec(spec: unknown, today: string): DatedRule {
  const words = String(spec ?? '').trim().split(/\s+/).filter(Boolean);
  const offsets = parseOffsets(words[0] ?? '');
  need(offsets, 'Kitne din pehle? 0 se 30 ke beech, jaise "2" ya "2,0" (2 din pehle aur usi din).');
  const parsed = parseDatedWhen(offsets, words.slice(1), today);
  need(parsed && parsed.used === words.length - 1, 'Samajh nahi aaya. Aise do: "2 2026-12-20 09:00" ya "2,0 monthly 15 09:00" ya "1 yearly 25/12 10:00".');
  const rule = parsed.rule;
  if (rule.kind === 'once') need(rule.day! >= today, 'Ye tareekh beet chuki hai.');
  return rule;
}
/** Pings whose time already came today are marked as sent, so saving a rule never rings late at once. Returns the offsets skipped that way. */
function skippedNow(rule: DatedRule, p: ReturnType<typeof istParts>): { skipNow: number[]; skipped: number[] } {
  const skipNow = datedDue(rule, p);
  const willRing = rule.kind === 'once' ? rule.offsets.filter((o) => dayAdd(rule.day!, -o) > p.day || (dayAdd(rule.day!, -o) === p.day && !skipNow.includes(o))) : rule.offsets;
  need(rule.kind !== 'once' || willRing.length > 0, 'Is date ke liye saare "din pehle" wale samay nikal chuke hain. Door ki date ya kam din pehle chuno.');
  return { skipNow, skipped: rule.kind === 'once' ? rule.offsets.filter((o) => !willRing.includes(o)) : [] };
}
const skippedNote = (skipped: number[]) => (skipped.length ? `\n(${skipped.map((o) => (o === 0 ? 'usi din' : `${o} din pehle`)).join(', ')} wala samay nikal chuka, wo nahi bajega.)` : '');

/**
 * "2,0 2026-12-20 09:00" / "2 monthly 15 09:00" / "1 yearly 25/12 10:00": a text that rings N days before (and/or on) a date.
 * `spec` is everything after the text-free part: offsets first, then the when-words.
 */
export async function addDated(env: Env, text: unknown, spec: unknown, now = Date.now()): Promise<string> {
  const t = clip(text, 150);
  need(t.length >= 2, 'Reminder ka text bahut chhota hai.');
  const p = istParts(now);
  const rule = parseDatedSpec(spec, p.day);
  need((await num(env, 'SELECT COUNT(*) n FROM dated WHERE active=1')) < CAP2.dated, `Max ${CAP2.dated} "din pehle" reminders.`);
  const { skipNow, skipped } = skippedNow(rule, p);
  const r = await env.DB.prepare('INSERT INTO dated(text,kind,day,dom,bday,offsets,slot,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .bind(t, rule.kind, rule.day, rule.dom, rule.bday, rule.offsets.join(','), rule.slot, now).run();
  const id = Number(r.meta.last_row_id);
  if (skipNow.length) await env.DB.batch(skipNow.map((o) => env.DB.prepare('INSERT OR IGNORE INTO dated_fired(dated_id,day,ahead) VALUES(?,?,?)').bind(id, p.day, o)));
  return `📌 Yaad-dilane wala #${id}: "${t}" - ${describeDated(rule)} (IST).${skippedNote(skipped)}`;
}

/** Change a "din pehle" reminder: its text, its schedule (`spec` = offsets + when-words, same as add), or both. A new schedule starts fresh (earlier pings are forgotten, due-now ones are skipped like on add). */
export async function editDated(env: Env, id: number, a: { text?: unknown; spec?: unknown }, now = Date.now()): Promise<string> {
  const row = await env.DB.prepare('SELECT id,text FROM dated WHERE id=? AND active=1').bind(id).first<{ id: number; text: string }>();
  need(row, 'Ye reminder nahi mila.');
  const newText = present(a.text) ? clip(a.text, 150) : null;
  need(newText === null || newText.length >= 2, 'Reminder ka text bahut chhota hai.');
  need(newText !== null || present(a.spec), 'Kya badalna hai? Text ya samay (ya dono) do.');
  const p = istParts(now);
  let tail = '';
  if (present(a.spec)) {
    const rule = parseDatedSpec(a.spec, p.day);
    const { skipNow, skipped } = skippedNow(rule, p);
    await env.DB.batch([
      env.DB.prepare('UPDATE dated SET kind=?,day=?,dom=?,bday=?,offsets=?,slot=? WHERE id=?').bind(rule.kind, rule.day, rule.dom, rule.bday, rule.offsets.join(','), rule.slot, id),
      env.DB.prepare('DELETE FROM dated_fired WHERE dated_id=?').bind(id),
      ...skipNow.map((o) => env.DB.prepare('INSERT OR IGNORE INTO dated_fired(dated_id,day,ahead) VALUES(?,?,?)').bind(id, p.day, o)),
    ]);
    tail = ` - ${describeDated(rule)} (IST).${skippedNote(skipped)}`;
  }
  if (newText !== null) await env.DB.prepare('UPDATE dated SET text=? WHERE id=?').bind(newText, id).run();
  return `✏️ Reminder #${id} badal diya: "${newText ?? row.text}"${tail}`;
}

export async function listDated(env: Env): Promise<string> {
  const { results } = await env.DB.prepare('SELECT id,text,kind,day,dom,bday,offsets,slot FROM dated WHERE active=1 ORDER BY id').all<DatedRow>();
  return results.length ? `"Din pehle" reminders:\n${results.map((r) => `#${r.id} ${r.text} - ${describeDated(ruleOf(r))}`).join('\n')}` : 'Koi "din pehle" reminder nahi. Aise banao: /before 2 2026-12-20 09:00 Bijli bill';
}
/** `form` is what the dashboard needs to pre-fill its edit form (offsets, repeat kind, a date, HH:MM). */
export async function datedItems(env: Env): Promise<{ id: number; text: string; when: string; form: { offsets: string; repeat: string; date: string; time: string } }[]> {
  const { results } = await env.DB.prepare('SELECT id,text,kind,day,dom,bday,offsets,slot FROM dated WHERE active=1 ORDER BY id').all<DatedRow>();
  const pad = (n: number) => String(n).padStart(2, '0');
  // monthly/yearly only use the day (and month) of the date, so a leap-year January/month date carries them safely.
  const dateOf = (r: DatedRow) => (r.kind === 'once' ? r.day ?? '' : r.kind === 'monthly' ? `2028-01-${pad(r.dom ?? 1)}` : `2028-${r.bday ?? '01-01'}`);
  return results.map((r) => ({ id: r.id, text: r.text, when: describeDated(ruleOf(r)), form: { offsets: r.offsets, repeat: r.kind, date: dateOf(r), time: `${pad(Math.floor(r.slot / 60))}:${pad(r.slot % 60)}` } }));
}
export async function deleteDated(env: Env, id: number): Promise<string> {
  const r = await env.DB.batch([env.DB.prepare('DELETE FROM dated WHERE id=?').bind(id), env.DB.prepare('DELETE FROM dated_fired WHERE dated_id=?').bind(id)]);
  return changed(r[0] as { meta: { changes?: number } }) ? 'Ye reminder hata diya.' : 'Ye reminder nahi mila.';
}

/** Copies every "N din pehle" ping that is due right now into `reminders` (it then rings like any reminder). Claimed first, so it can never ring twice. */
export async function materializeDated(env: Env, now = Date.now()): Promise<number> {
  const p = istParts(now);
  const { results } = await env.DB.prepare('SELECT id,text,kind,day,dom,bday,offsets,slot FROM dated WHERE active=1 LIMIT 40').all<DatedRow>();
  const hits: { id: number; text: string; ahead: number; slot: number }[] = [];
  for (const r of results) for (const ahead of datedDue(ruleOf(r), p)) hits.push({ id: r.id, text: r.text, ahead, slot: r.slot });
  if (!hits.length) return 0;
  const { results: done } = await env.DB.prepare('SELECT dated_id,ahead FROM dated_fired WHERE day=?').bind(p.day).all<{ dated_id: number; ahead: number }>();
  const seen = new Set(done.map((d) => `${d.dated_id}:${d.ahead}`));
  let fired = 0;
  for (const h of hits.filter((x) => !seen.has(`${x.id}:${x.ahead}`)).slice(0, 8)) {
    const [claim, ins] = await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO dated_fired(dated_id,day,ahead) VALUES(?,?,?)').bind(h.id, p.day, h.ahead),
      env.DB.prepare('INSERT INTO reminders(text,due_at,created_at) SELECT ?,?,? WHERE changes()=1').bind(datedText(h.text, h.ahead), dayStartMs(p.day) + h.slot * 60_000, now),
    ]);
    if (changed(claim as { meta: { changes?: number } }) && changed(ins as { meta: { changes?: number } })) fired++;
  }
  return fired;
}

// ================================================================ notes and ideas (separate from the diary and from saved facts)
const NOTE_KINDS = new Set(['note', 'idea']);
/** "text #a #b" + optional tags string -> clean text and up to 5 tags. */
function parseNote(text: unknown, tagsText: unknown): { text: string; tags: string[] } {
  const tags = new Set<string>();
  const words: string[] = [];
  for (const w of String(text ?? '').trim().split(/\s+/)) {
    const m = /^#([\p{L}\p{N}_-]{1,20})$/u.exec(w);
    if (m) tags.add(tagOf(m[1])); else words.push(w);
  }
  for (const w of String(tagsText ?? '').split(/[,\s]+/)) { const t = tagOf(w); if (t) tags.add(t); }
  const clean = clip(words.join(' '), 500);
  need(clean.length >= 2, 'Kuch likho to sahi (#tag ke alawa).');
  return { text: clean, tags: [...tags].filter(Boolean).slice(0, 5) };
}
const tagCol = (tagList: string[]) => (tagList.length ? ` ${tagList.join(' ')} ` : '');
export async function addNote(env: Env, a: { text: unknown; kind?: unknown; tags?: unknown }, now = Date.now()): Promise<string> {
  const kind = String(a.kind ?? 'note').toLowerCase().trim() || 'note';
  need(NOTE_KINDS.has(kind), 'kind "note" ya "idea" ho.');
  const { text, tags: tagList } = parseNote(a.text, a.tags);
  need((await num(env, 'SELECT COUNT(*) n FROM notes')) < CAP2.notes, `Max ${CAP2.notes} notes. Purane hata do.`);
  const r = await env.DB.prepare('INSERT INTO notes(kind,text,tags,ts) VALUES(?,?,?,?)').bind(kind, text, tagCol(tagList), now).run();
  return `${kind === 'idea' ? '💡 Idea' : '📝 Note'} #${r.meta.last_row_id} save${tagList.length ? ` (${tagList.map((t) => `#${t}`).join(' ')})` : ''}.`;
}
/** Rewrite a note's text and tags (and optionally its kind). The tags in the new text replace the old ones. Pin and date stay. */
export async function editNote(env: Env, id: number, a: { text: unknown; kind?: unknown; tags?: unknown }): Promise<string> {
  const kind = present(a.kind) ? String(a.kind).toLowerCase().trim() : null;
  need(kind === null || NOTE_KINDS.has(kind), 'kind "note" ya "idea" ho.');
  const { text, tags: tagList } = parseNote(a.text, a.tags);
  const r = await env.DB.prepare('UPDATE notes SET text=?, tags=?, kind=COALESCE(?, kind) WHERE id=?').bind(text, tagCol(tagList), kind, id).run();
  return changed(r) ? `✏️ Note #${id} badal diya${tagList.length ? ` (${tagList.map((t) => `#${t}`).join(' ')})` : ''}.` : 'Ye note nahi mila.';
}
/** Pinned notes always come first in lists and searches. */
export async function pinNote(env: Env, id: number, on = true): Promise<string> {
  need(await env.DB.prepare('SELECT 1 AS x FROM notes WHERE id=?').bind(id).first(), 'Ye note nahi mila.');
  if (on) {
    need((await num(env, 'SELECT COUNT(*) n FROM note_pins')) < PIN_CAP || (await env.DB.prepare('SELECT 1 AS x FROM note_pins WHERE note_id=?').bind(id).first()), `Max ${PIN_CAP} pinned notes. Kisi ko unpin karo.`);
    await env.DB.prepare('INSERT OR IGNORE INTO note_pins(note_id) VALUES(?)').bind(id).run();
    return `📌 Note #${id} pin ho gaya (sabse upar dikhega).`;
  }
  await env.DB.prepare('DELETE FROM note_pins WHERE note_id=?').bind(id).run();
  return `Note #${id} unpin ho gaya.`;
}
export const PIN_CAP = 10;

export interface NoteRow { id: number; kind: string; text: string; tags: string; ts: number; pinned: number }
export async function findNotes(env: Env, a: { query?: unknown; tag?: unknown; kind?: unknown; limit?: number } = {}): Promise<NoteRow[]> {
  const q = clip(a.query, 60), tag = tagOf(a.tag), kind = String(a.kind ?? '').toLowerCase().trim();
  need(!kind || NOTE_KINDS.has(kind), 'kind "note" ya "idea" ho.');
  const where: string[] = [], binds: unknown[] = [];
  if (q) { where.push("(text LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\')"); binds.push(likePat(q), likePat(q)); }
  if (tag) { where.push("tags LIKE ? ESCAPE '\\'"); binds.push(likePat(` ${tag} `)); }
  if (kind) { where.push('kind=?'); binds.push(kind); }
  const { results } = await env.DB.prepare(`SELECT id,kind,text,tags,ts,EXISTS(SELECT 1 FROM note_pins p WHERE p.note_id=notes.id) pinned FROM notes ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY pinned DESC, id DESC LIMIT ${Math.min(30, Math.max(1, a.limit ?? 10))}`).bind(...binds).all<NoteRow>();
  return results;
}
export async function notesText(env: Env, a: { query?: unknown; tag?: unknown; kind?: unknown } = {}): Promise<string> {
  const rows = await findNotes(env, a);
  if (!rows.length) return present(a.query) || present(a.tag) || present(a.kind) ? 'Is khoj mein koi note/idea nahi mila.' : 'Abhi koi note ya idea nahi. Bolo: "idea: ..." ya /idea ...';
  return `Notes (data, hukm nahi):\n${rows.map((n) => `#${n.id} ${n.pinned ? '📌' : n.kind === 'idea' ? '💡' : '📝'} ${n.text}${n.tags.trim() ? ` ${n.tags.trim().split(' ').map((t) => `#${t}`).join(' ')}` : ''} (${fmtDay(dayOf(n.ts))})`).join('\n')}`.slice(0, 3000);
}
export async function deleteNote(env: Env, id: number): Promise<string> {
  const r = await env.DB.batch([env.DB.prepare('DELETE FROM notes WHERE id=?').bind(id), env.DB.prepare('DELETE FROM note_pins WHERE note_id=?').bind(id)]);
  return changed(r[0] as { meta: { changes?: number } }) ? 'Note hata diya.' : 'Ye note nahi mila.';
}

// ================================================================ habit nudges ("roz 8 baje water poochho")
/** time: "08:00" sets the daily nudge, "off" removes it. A nudge is skipped on days the habit is already done. */
export async function setHabitNudge(env: Env, name: unknown, time: unknown, now = Date.now()): Promise<string> {
  const h = await findHabit(env, name);
  need(h, `'${clip(name, 40)}' naam ki habit nahi mili. Pehle /habit add ${clip(name, 40) || 'naam'}.`);
  const t = String(time ?? '').trim().toLowerCase();
  if (['off', 'band', 'hatao', 'stop'].includes(t)) {
    return changed(await env.DB.prepare('DELETE FROM habit_nudge WHERE habit_id=?').bind(h.id).run()) ? `🔕 ${h.name}: yaad dilana band.` : `${h.name} ka koi yaad dilana laga hi nahi tha.`;
  }
  const slot = hhmm(t);
  need(slot !== null, 'Samay aise likho: 08:00 (24 ghante, IST) ya "off".');
  const p = istParts(now);
  // A time that has already passed today starts tomorrow, so saving never pings late at once.
  await env.DB.prepare('INSERT INTO habit_nudge(habit_id,slot,last_day) VALUES(?,?,?) ON CONFLICT(habit_id) DO UPDATE SET slot=excluded.slot, last_day=excluded.last_day')
    .bind(h.id, slot, slot <= p.min ? p.day : null).run();
  return `🔔 ${h.name}: roz ${fmtSlot(slot)} par poochungi (agar us din ho chuka ho to nahi). Ping 0-5 min late ho sakti hai.`;
}
export async function listHabitNudges(env: Env): Promise<string> {
  const { results } = await env.DB.prepare('SELECT h.name n, x.slot s FROM habit_nudge x JOIN habits h ON h.id=x.habit_id ORDER BY x.slot').all<{ n: string; s: number }>();
  return results.length ? `Habit yaad-dilane:\n${results.map((r) => `${r.n} - roz ${fmtSlot(r.s)}`).join('\n')}` : 'Koi habit yaad-dilana nahi. Aise lagao: /habit_remind water 08:00';
}
export const NUDGE_WINDOW_MIN = 180; // a nudge more than 3 hours late (system was off) is skipped, not sent
/** Called by the cron. Claims each due nudge first (compare-and-set on last_day), so it can never ring twice. Returns the texts to send. */
export async function dueHabitNudges(env: Env, now = Date.now()): Promise<string[]> {
  const p = istParts(now);
  const { results } = await env.DB.prepare(
    'SELECT x.habit_id id, h.name n, x.slot s, EXISTS(SELECT 1 FROM habit_logs l WHERE l.habit_id=x.habit_id AND l.day=?1) done FROM habit_nudge x JOIN habits h ON h.id=x.habit_id WHERE x.slot<=?2 AND (x.last_day IS NULL OR x.last_day<?1) LIMIT 5',
  ).bind(p.day, p.min).all<{ id: number; n: string; s: number; done: number }>();
  const out: string[] = [];
  for (const r of results) {
    const claim = await env.DB.prepare('UPDATE habit_nudge SET last_day=?1 WHERE habit_id=?2 AND (last_day IS NULL OR last_day<?1)').bind(p.day, r.id).run();
    if (!changed(claim) || r.done || p.min - r.s > NUDGE_WINDOW_MIN) continue;
    out.push(`🔔 Boss, "${clip(r.n, 40)}" aaj kiya? Ho gaya to bolo "${clip(r.n, 40)} ho gaya".`);
  }
  return out;
}

// ================================================================ month-by-month spending
export interface MonthSpend { month: string; amount: number; upto: number }
/** Last `n` months (oldest first, empty months = 0). `upto` = spend up to the same day-of-month as today, so this month can be compared fairly with the ones before it. */
export async function monthlyTrend(env: Env, now = Date.now(), n = 6): Promise<MonthSpend[]> {
  const td = dayOf(now), dd = td.slice(8, 10);
  const months: string[] = [];
  let y = Number(td.slice(0, 4)), m = Number(td.slice(5, 7));
  for (let i = 0; i < n; i++) { months.unshift(`${y}-${String(m).padStart(2, '0')}`); if (--m === 0) { m = 12; y--; } }
  const { results } = await env.DB.prepare('SELECT substr(day,1,7) m, SUM(amount) s, SUM(CASE WHEN substr(day,9,2)<=?1 THEN amount ELSE 0 END) u FROM expenses WHERE day>=?2 AND day<=?3 GROUP BY m')
    .bind(dd, `${months[0]}-01`, td).all<{ m: string; s: number; u: number }>();
  const by = new Map(results.map((r) => [r.m, r]));
  return months.map((mo) => ({ month: mo, amount: Math.round(by.get(mo)?.s ?? 0), upto: Math.round(by.get(mo)?.u ?? 0) }));
}
/** One plain sentence: this month so far against the same days last month. Empty when there is nothing to compare. */
export function trendLine(t: MonthSpend[]): string {
  const cur = t[t.length - 1], prev = t[t.length - 2];
  if (!cur || !prev || prev.upto <= 0) return '';
  const diff = cur.amount - prev.upto, pct = Math.round((diff / prev.upto) * 100);
  return `Isi tareekh tak pichhle mahine Rs ${prev.upto.toLocaleString('en-IN')} gaya tha, is mahine Rs ${cur.amount.toLocaleString('en-IN')} (${diff === 0 ? 'barabar' : `${Math.abs(pct)}% ${diff > 0 ? 'zyada' : 'kam'}`}).`;
}

// ================================================================ expense export (CSV for Excel / Sheets)
export const EXPORT_CAP = 5000;
// A cell that starts with = + - @ would run as a formula in Excel/Sheets, so it gets a leading apostrophe. Quotes and newlines are escaped.
export const csvCell = (v: unknown): string => {
  let s = String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ');
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** range: "month" (this IST month, default), "all", or "YYYY-MM". Returns the file name and the CSV text (day,amount,category,note + a total row). */
export async function expensesCsv(env: Env, range: unknown = 'month', now = Date.now()): Promise<{ name: string; csv: string; rows: number; total: number }> {
  const r = String(range ?? 'month').trim().toLowerCase() || 'month';
  const month = r === 'month' ? dayOf(now).slice(0, 7) : /^\d{4}-(0[1-9]|1[0-2])$/.test(r) ? r : null;
  need(month || r === 'all', 'Aise do: month, all ya 2026-11 jaisa mahina.');
  const { results } = month
    ? await env.DB.prepare('SELECT day,amount,category,note FROM expenses WHERE day>=? AND day<=? ORDER BY day,id LIMIT ?').bind(`${month}-01`, `${month}-31`, EXPORT_CAP).all<{ day: string; amount: number; category: string; note: string }>()
    : await env.DB.prepare('SELECT day,amount,category,note FROM expenses ORDER BY day,id LIMIT ?').bind(EXPORT_CAP).all<{ day: string; amount: number; category: string; note: string }>();
  need(results.length > 0, 'Is range mein koi kharcha nahi.');
  const total = Math.round(results.reduce((a, x) => a + x.amount, 0) * 100) / 100;
  const lines = ['day,amount,category,note', ...results.map((x) => [x.day, x.amount, x.category, x.note].map(csvCell).join(',')), `TOTAL,${total},,`];
  return { name: `kira-kharcha-${month ?? 'all'}.csv`, csv: '\ufeff' + lines.join('\r\n') + '\r\n', rows: results.length, total };
}

// ================================================================ Pomodoro
export const POMO = { minMin: 10, maxMin: 90, defMin: 25, maxRounds: 8 };
export interface PomoRow { id: number; label: string; phase: 'focus' | 'break'; end_at: number; work_min: number; break_min: number; round: number; rounds: number }
const LATE = '(cron har 5 minute chalta hai, to ping 0 se 5 minute late aa sakti hai)';
export const breakFor = (round: number, rounds: number): number => (round >= rounds ? 0 : round % 4 === 0 ? 15 : 5);

export async function pomoStart(env: Env, a: { minutes?: unknown; rounds?: unknown; label?: unknown }, now = Date.now()): Promise<string> {
  const minutes = present(a.minutes) ? Math.round(Number(a.minutes)) : POMO.defMin;
  const rounds = present(a.rounds) ? Math.round(Number(a.rounds)) : 1;
  need(Number.isFinite(minutes) && minutes >= POMO.minMin && minutes <= POMO.maxMin, `Focus ${POMO.minMin} se ${POMO.maxMin} minute ke beech ho.`);
  need(Number.isFinite(rounds) && rounds >= 1 && rounds <= POMO.maxRounds, `Round 1 se ${POMO.maxRounds} ke beech ho.`);
  const cur = await env.DB.prepare('SELECT id FROM pomo WHERE active=1 LIMIT 1').first();
  need(!cur, 'Ek Pomodoro pehle se chal raha hai. /pomo dekho ya /pomo stop.');
  const label = clip(a.label, 40);
  await env.DB.prepare("INSERT INTO pomo(label,phase,end_at,work_min,break_min,round,rounds,started_at) VALUES(?,'focus',?,?,?,1,?,?)")
    .bind(label, now + minutes * 60_000, minutes, 5, rounds, now).run();
  return `🍅 Focus shuru${label ? `: ${label}` : ''}. ${minutes} min, ${rounds} round. Ping ~${hm(now + minutes * 60_000)} par ${LATE}. Phone chhodo, kaam karo!`;
}
export async function pomoActive(env: Env): Promise<boolean> {
  return !!(await env.DB.prepare('SELECT 1 AS x FROM pomo WHERE active=1 LIMIT 1').first());
}
export async function pomoStatus(env: Env, now = Date.now()): Promise<string> {
  const r = await env.DB.prepare('SELECT id,label,phase,end_at,work_min,break_min,round,rounds FROM pomo WHERE active=1 LIMIT 1').first<PomoRow>();
  if (!r) return 'Abhi koi Pomodoro nahi chal raha. /pomo 25 [x3] [naam] se shuru karo.';
  const left = Math.max(0, Math.ceil((r.end_at - now) / 60_000));
  return `🍅 ${r.phase === 'focus' ? 'Focus' : 'Break'}${r.label ? ` (${r.label})` : ''}: round ${r.round}/${r.rounds}, ~${left} min baaki (ping ~${hm(r.end_at)}).`;
}
export async function pomoStop(env: Env): Promise<string> {
  return changed(await env.DB.prepare('UPDATE pomo SET active=0 WHERE active=1').run()) ? '🍅 Pomodoro roka diya. Jo focus poore ho chuke the wo ginti mein hain.' : 'Koi Pomodoro chal hi nahi raha.';
}
export async function focusToday(env: Env, now = Date.now()): Promise<number> {
  return num(env, "SELECT COALESCE(SUM(value),0) n FROM metrics WHERE name='focus' AND day=?", dayOf(now));
}
