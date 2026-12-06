// Phase 13 pure logic (no I/O): dates, birthdays, streaks, spaced repetition, repeat rules, small parsers. Fully unit-tested.
import type { IstParts } from '../friday/schedule.ts';
import { canonLead, spokenNumbers } from './../lib/lang.ts';
import { fmt12, parseClock } from '../lib/time.ts';

const DAY_MS = 86_400_000;
export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True only for a real calendar day "YYYY-MM-DD" (2026-02-30 is false). */
export function validDay(s: string): boolean {
  if (!DAY_RE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(s);
}
export const dayAdd = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
export const dowOf = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();
export const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate(); // month 1-12
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export const fmtDay = (day: string): string => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short' }).format(new Date(`${day}T00:00:00Z`));
/** "05-12" -> "12 May". */
export const fmtBday = (bday: string): string => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`2000-${bday}T00:00:00Z`));
export const WEEKDAY_NAMES = ['Ravivar', 'Somvar', 'Mangalvar', 'Budhvar', 'Guruvar', 'Shukravar', 'Shanivar'];

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0, ravivar: 0, itwar: 0, monday: 1, mon: 1, somvar: 1, somwar: 1, tuesday: 2, tue: 2, tues: 2, mangalvar: 2, mangalwar: 2,
  wednesday: 3, wed: 3, budhvar: 3, budhwar: 3, thursday: 4, thu: 4, thur: 4, thurs: 4, guruvar: 4, guruwar: 4, veervar: 4,
  friday: 5, fri: 5, shukravar: 5, shukrawar: 5, saturday: 6, sat: 6, shanivar: 6, shaniwar: 6,
};
export const weekdayNum = (s: string): number | undefined => WEEKDAYS[s.trim().toLowerCase()];

/**
 * Turns a person's day words into YYYY-MM-DD. `dir` says which way ambiguous words point: "kal" is tomorrow for a due date
 * ('future') and yesterday for something already done ('past'). A weekday name means the next (or last) such day, never today.
 */
export function parseDayWord(input: string, today: string, dir: 'future' | 'past' = 'future'): string | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  if (DAY_RE.test(s)) return validDay(s) ? s : null;
  const sign = dir === 'future' ? 1 : -1;
  if (['aaj', 'today', 'abhi'].includes(s)) return today;
  if (['kal', 'tomorrow', 'tmrw'].includes(s)) return dayAdd(today, sign);
  if (['parso', 'parson', 'day after tomorrow'].includes(s)) return dayAdd(today, 2 * sign);
  if (['yesterday', 'beeta kal'].includes(s)) return dayAdd(today, -1);
  let m = /^(?:in )?(\d{1,3}) ?(?:d|days?|din)(?: baad| later)?$/.exec(s);
  if (m) return dayAdd(today, Number(m[1]) * sign);
  const wd = weekdayNum(s);
  if (wd !== undefined) {
    const cur = dowOf(today);
    const delta = dir === 'future' ? ((wd - cur + 6) % 7) + 1 : -(((cur - wd + 6) % 7) + 1);
    return dayAdd(today, delta);
  }
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s); // Indian order DD-MM-YYYY
  if (m) { const d = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; return validDay(d) ? d : null; }
  m = /^(\d{1,2})[/-](\d{1,2})$/.exec(s); // DD/MM, year picked so the date lies in the right direction
  if (m) {
    const year = Number(today.slice(0, 4));
    const mk = (y: number) => `${y}-${m![2].padStart(2, '0')}-${m![1].padStart(2, '0')}`;
    let d = mk(year);
    if (!validDay(d)) return null;
    if (dir === 'future' && d < today) d = mk(year + 1);
    if (dir === 'past' && d > today) d = mk(year - 1);
    return validDay(d) ? d : null;
  }
  return null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthOf = (w: string): number => (w.length >= 3 ? MONTHS.indexOf(w.slice(0, 3)) + 1 : 0);
const MAX_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Birthday text -> "MM-DD" (+ optional birth year). Accepts YYYY-MM-DD, MM-DD, "12 May [1999]", "May 12", and Indian DD/MM[/YYYY]. */
export function parseBirthday(input: string, thisYear = new Date().getUTCFullYear()): { bday: string; byear: number | null } | null {
  const s = input.trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');
  let mo = 0, d = 0, y: number | null = null, m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) { y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]); }
  else if ((m = /^(\d{2})-(\d{2})$/.exec(s))) { mo = Number(m[1]); d = Number(m[2]); }
  else if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(s))) { d = Number(m[1]); mo = Number(m[2]); y = m[3] ? Number(m[3]) : null; }
  else if ((m = /^(\d{1,2}) ([a-z]+)(?: (\d{4}))?$/.exec(s))) { d = Number(m[1]); mo = monthOf(m[2]); y = m[3] ? Number(m[3]) : null; }
  else if ((m = /^([a-z]+) (\d{1,2})(?: (\d{4}))?$/.exec(s))) { mo = monthOf(m[1]); d = Number(m[2]); y = m[3] ? Number(m[3]) : null; }
  else return null;
  if (mo < 1 || mo > 12 || d < 1 || d > MAX_DAYS[mo - 1]) return null;
  if (y !== null) {
    if (y < 1900 || y > thisYear) return null;
    if (mo === 2 && d === 29 && !isLeap(y)) return null;
  }
  return { bday: `${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`, byear: y };
}

/** Days from `today` until the next occurrence of "MM-DD" (0 = today). 29 Feb is celebrated on 28 Feb in non-leap years. */
export function daysUntilBirthday(bday: string, today: string): number {
  const year = Number(today.slice(0, 4));
  const at = (y: number) => (bday === '02-29' && !isLeap(y) ? `${y}-02-28` : `${y}-${bday}`);
  let next = at(year);
  if (next < today) next = at(year + 1);
  return daysBetween(today, next);
}

/** Consecutive days ending today (or yesterday, so a streak is not lost until the day is actually over). */
export function streak(days: Iterable<string>, today: string): number {
  const set = new Set(days);
  let d = set.has(today) ? today : dayAdd(today, -1), n = 0;
  while (set.has(d)) { n++; d = dayAdd(d, -1); }
  return n;
}

export interface CardState { ease: number; ivl: number; reps: number }
/** SM-2 spaced repetition. q is the recall grade 0-5 (below 3 = forgot). Returns the new state and days until the next review. */
export function sm2(c: CardState, q: number): CardState & { next: number } {
  const g = Math.max(0, Math.min(5, Math.round(q)));
  let { ease, ivl, reps } = c;
  if (g < 3) { reps = 0; ivl = 1; }
  else {
    reps += 1;
    ivl = reps === 1 ? 1 : reps === 2 ? 6 : Math.max(1, Math.round(ivl * ease));
    ease = Math.max(1.3, ease + 0.1 - (5 - g) * (0.08 + (5 - g) * 0.02));
  }
  return { ease: Math.round(ease * 100) / 100, ivl, reps, next: ivl };
}

export type RepeatKind = 'daily' | 'weekly' | 'monthly' | 'weekdays' | 'weekends' | 'monthlylast';
export interface RepeatRule { kind: RepeatKind; dow: number | null; dom: number | null; slot: number }
export const hhmm = (s: string): number | null => parseClock(s); // 24h "20:30" or 12h "8:30 PM"
const pad = (n: number) => String(n).padStart(2, '0');
/** For SHOWING a time to Boss: 12-hour "8:30 AM" (v5.14). */
export const fmtSlot = (min: number): string => fmt12(min);
/** For STORING a time in a setting: 24h "HH:MM". */
export const fmtSlot24 = (min: number): string => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

/** "daily 08:00" | "weekdays 09:00" | "weekends 09:00" | "weekly monday 09:00" | "monthly 5 09:00" | "monthly last 18:00" (IST). */
export function parseRepeatWhen(input: string): RepeatRule | null {
  const p = input.trim().toLowerCase().split(/\s+/);
  if (p[0] === 'daily' && p.length === 2) { const t = hhmm(p[1]); return t === null ? null : { kind: 'daily', dow: null, dom: null, slot: t }; }
  if ((p[0] === 'weekdays' || p[0] === 'weekends') && p.length === 2) { const t = hhmm(p[1]); return t === null ? null : { kind: p[0], dow: null, dom: null, slot: t }; }
  if (p[0] === 'monthly' && p[1] === 'last' && p.length === 3) { const t = hhmm(p[2]); return t === null ? null : { kind: 'monthlylast', dow: null, dom: null, slot: t }; }
  if (p[0] === 'weekly' && p.length === 3) { const d = weekdayNum(p[1]), t = hhmm(p[2]); return d === undefined || t === null ? null : { kind: 'weekly', dow: d, dom: null, slot: t }; }
  if (p[0] === 'monthly' && p.length === 3) { const d = Number(p[1]), t = hhmm(p[2]); return Number.isInteger(d) && d >= 1 && d <= 31 && t !== null ? { kind: 'monthly', dow: null, dom: d, slot: t } : null; }
  return null;
}
export function describeRepeat(r: RepeatRule): string {
  if (r.kind === 'daily') return `roz ${fmtSlot(r.slot)}`;
  if (r.kind === 'weekdays') return `Somvar se Shukravar ${fmtSlot(r.slot)}`;
  if (r.kind === 'weekends') return `Shanivar-Ravivar ${fmtSlot(r.slot)}`;
  if (r.kind === 'monthlylast') return `har mahine ke aakhri din ${fmtSlot(r.slot)}`;
  if (r.kind === 'weekly') return `har ${WEEKDAY_NAMES[r.dow ?? 0]} ${fmtSlot(r.slot)}`;
  return `har mahine ki ${r.dom} tareekh ${fmtSlot(r.slot)}`;
}
/** Does this rule fire today, and has its time of day come? A 31st-of-month rule fires on the last day of shorter months. */
export function repeatDue(r: RepeatRule, p: IstParts): boolean {
  if (p.min < r.slot) return false;
  if (r.kind === 'daily') return true;
  if (r.kind === 'weekly') return p.dow === r.dow;
  if (r.kind === 'weekdays') return p.dow >= 1 && p.dow <= 5;
  if (r.kind === 'weekends') return p.dow === 0 || p.dow === 6;
  if (r.kind === 'monthlylast') return Number(p.day.slice(8, 10)) === daysInMonth(Number(p.day.slice(0, 4)), Number(p.day.slice(5, 7)));
  const y = Number(p.day.slice(0, 4)), mo = Number(p.day.slice(5, 7)), dom = Number(p.day.slice(8, 10));
  return dom === Math.min(r.dom ?? 1, daysInMonth(y, mo));
}

/** "due:kal p:1 #work Bijli bill bharna" -> title + options. Only Telegram commands use this. */
export function parseTaskTokens(text: string): { title: string; due?: string; prio?: number; tag?: string } {
  const out: { title: string; due?: string; prio?: number; tag?: string } = { title: '' };
  const rest: string[] = [];
  for (const t of text.trim().split(/\s+/)) {
    let m: RegExpExecArray | null;
    if ((m = /^due:(\S+)$/i.exec(t))) out.due = m[1];
    else if ((m = /^p:([123])$/i.exec(t))) out.prio = Number(m[1]);
    else if ((m = /^#([\p{L}\p{N}_-]{1,20})$/u.exec(t))) out.tag = m[1];
    else rest.push(t);
  }
  out.title = rest.join(' ');
  return out;
}

/** "250", "₹1,200", "Rs 1.5k", "2k" -> number, or null. */
export function parseAmount(s: string): number | null {
  const m = /^(?:rs\.?|inr|₹)?\s*(-?\d[\d,]*(?:\.\d+)?)\s*(k)?$/i.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1);
  return Number.isFinite(n) ? n : null;
}

/** "overdue 2 din" / "aaj" / "kal" / "Mon 07 Dec" for a due day. */
export function dueLabel(due: string | null, today: string): string {
  if (!due) return '';
  const diff = daysBetween(today, due);
  if (diff < 0) return `OVERDUE ${-diff} din`;
  if (diff === 0) return 'aaj';
  if (diff === 1) return 'kal';
  return fmtDay(due);
}

/** Escapes % and _ so user text can sit safely inside a LIKE pattern (use with ESCAPE '\'). */
export const likePat = (s: string): string => `%${s.replace(/[\\%_]/g, '\\$&')}%`;

/** Weighted decision matrix. weights "price=5, quality=3"; scores "Phone A: price=4, quality=5; Phone B: price=5, quality=3". */
export function decisionMatrix(weightsText: string, scoresText: string): string {
  const pairs = (t: string) => t.split(/[,\n]/).map((x) => x.trim()).filter(Boolean).map((x) => { const [k, v] = x.split('='); return [k?.trim().toLowerCase(), Number(v)] as const; });
  const weights = new Map<string, number>();
  for (const [k, v] of pairs(weightsText)) { if (k && Number.isFinite(v) && v > 0 && v <= 10) weights.set(k, v); }
  if (weights.size < 1 || weights.size > 10) return 'Criteria aise do: "price=5, quality=3" (weight 1-10, kam se kam 1, zyada se zyada 10).';
  const rows: { name: string; total: number; missing: string[] }[] = [];
  for (const block of scoresText.split(';').map((x) => x.trim()).filter(Boolean).slice(0, 10)) {
    const i = block.indexOf(':');
    if (i < 1) continue;
    const name = block.slice(0, i).trim().slice(0, 40);
    const sc = new Map(pairs(block.slice(i + 1)).filter(([k, v]) => k && Number.isFinite(v) && v >= 0 && v <= 10) as [string, number][]);
    let total = 0; const missing: string[] = [];
    for (const [k, w] of weights) { const v = sc.get(k); if (v === undefined) missing.push(k); else total += w * v; }
    rows.push({ name, total, missing });
  }
  if (rows.length < 2) return 'Kam se kam 2 options chahiye: "Phone A: price=4, quality=5; Phone B: price=5, quality=3".';
  const max = [...weights.values()].reduce((a, w) => a + w * 10, 0);
  rows.sort((a, b) => b.total - a.total);
  const lines = rows.map((r, i) => `${i + 1}. ${r.name}: ${Math.round((r.total / max) * 100)}/100${r.missing.length ? ` (score nahi diya: ${r.missing.join(', ')}, 0 maana)` : ''}`);
  const tie = rows[0].total === rows[1].total;
  return `Decision matrix (score 0-10, weight ke saath):\n${lines.join('\n')}\n${tie ? 'Dono barabar hain, koi aur criteria jodo.' : `Number ke hisaab se aage: ${rows[0].name}. Ye sirf aapke diye number ka hisaab hai.`}`;
}

/** Pomodoro schedule: 25 min work / 5 min break, a 15 min break after every 4th block. */
export function focusPlan(totalMin: number, startMin: number | null): string {
  const total = Math.round(totalMin);
  if (!(total >= 10 && total <= 600)) return 'Kaam ke minute 10 se 600 ke beech do.';
  const lines: string[] = [];
  let t = startMin ?? 0, left = total, n = 0;
  const label = (m: number) => (startMin === null ? `+${m} min` : fmtSlot(m % 1440));
  while (left > 0) {
    const w = Math.min(25, left);
    n++; lines.push(`${label(t)}  Focus #${n} (${w} min)`);
    t += w; left -= w;
    if (left > 0) { const b = n % 4 === 0 ? 15 : 5; lines.push(`${label(t)}  Break (${b} min)`); t += b; }
  }
  lines.push(`${label(t)}  Khatam`);
  return `Focus plan (${total} min kaam, ${n} block):\n${lines.join('\n')}\nBreak mein phone/scroll nahi, paani piyo aur thoda chalo.`;
}

// ======================================================================= Phase 15 pure logic

/** "2" | "2,1,0" | "2 1 0" -> sorted unique days-before (0 = on the day), each 0-30, at most 4. */
export function parseOffsets(input: string): number[] | null {
  const parts = input.trim().split(/[,\s]+/).filter(Boolean);
  if (!parts.length || parts.length > 4) return null;
  const out = new Set<number>();
  for (const p of parts) { if (!/^\d{1,2}$/.test(p)) return null; const n = Number(p); if (n > 30) return null; out.add(n); }
  return [...out].sort((a, b) => b - a);
}

export type DatedKind = 'once' | 'monthly' | 'yearly';
export interface DatedRule { kind: DatedKind; day: string | null; dom: number | null; bday: string | null; offsets: number[]; slot: number }

/**
 * Words after the offsets: "2026-12-20 09:00" (once), "monthly 15 09:00" or "yearly 25/12 09:00" (DD/MM or "25 Dec").
 * `words` is what the person typed after the offsets, `today` is the IST day. Returns the rule plus how many words were used.
 */
export function parseDatedWhen(offsets: number[], words: string[], today: string): { rule: DatedRule; used: number } | null {
  const w0 = (words[0] ?? '').toLowerCase();
  const time = (s: string | undefined) => (s === undefined ? null : hhmm(s));
  if (w0 === 'monthly') {
    const dom = Number(words[1]), slot = time(words[2]);
    if (!Number.isInteger(dom) || dom < 1 || dom > 31 || slot === null) return null;
    return { rule: { kind: 'monthly', day: null, dom, bday: null, offsets, slot }, used: 3 };
  }
  if (w0 === 'yearly') {
    const b = parseBirthday(words[1] ?? '', 9999), slot = time(words[2]);
    if (!b || b.byear !== null || slot === null) return null;
    return { rule: { kind: 'yearly', day: null, dom: null, bday: b.bday, offsets, slot }, used: 3 };
  }
  const day = parseDayWord(words[0] ?? '', today), slot = time(words[1]);
  if (!day || slot === null) return null;
  return { rule: { kind: 'once', day, dom: null, bday: null, offsets, slot }, used: 2 };
}

/** Does the event itself fall on `day`? A 31st rule falls on the last day of shorter months; 29 Feb is kept on 28 Feb in non-leap years. */
export function occursOn(r: Pick<DatedRule, 'kind' | 'day' | 'dom' | 'bday'>, day: string): boolean {
  if (r.kind === 'once') return r.day === day;
  if (r.kind === 'monthly') return Number(day.slice(8, 10)) === Math.min(r.dom ?? 1, daysInMonth(Number(day.slice(0, 4)), Number(day.slice(5, 7))));
  if (!r.bday) return false;
  const y = Number(day.slice(0, 4));
  return (r.bday === '02-29' && !isLeap(y) ? '02-28' : r.bday) === day.slice(5);
}

/** Which "days before" pings are due right now (their time of day has come)? Already-sent ones are filtered out by the caller. */
export function datedDue(r: DatedRule, p: IstParts): number[] {
  if (p.min < r.slot) return [];
  return r.offsets.filter((o) => occursOn(r, dayAdd(p.day, o)));
}

export function datedText(text: string, ahead: number): string {
  return ahead === 0 ? `📌 Aaj hai: ${text}` : ahead === 1 ? `📌 Kal hai: ${text}` : `📌 ${ahead} din baad hai: ${text}`;
}
export function describeDated(r: DatedRule): string {
  const when = r.kind === 'once' ? `${r.day}` : r.kind === 'monthly' ? `har mahine ki ${r.dom} tareekh` : `har saal ${fmtBday(r.bday ?? '01-01')}`;
  const ahead = r.offsets.map((o) => (o === 0 ? 'usi din' : `${o} din pehle`)).join(' + ');
  return `${when} (${ahead}, ${fmtSlot(r.slot)})`;
}

// ---- spoken / typed quick entry ("Kharcha 200 chai"). No AI: a few strict patterns, anything else is refused with help.
const DEVA_DIGITS = '०१२३४५६७८९';
export const asciiDigits = (s: string): string => s.replace(/[०-९]/g, (d) => String(DEVA_DIGITS.indexOf(d)));

const EXPENSE_CATS: [string, RegExp][] = [
  ['food', /^(chai|chay|tea|coffee|cafe|khana|khane|lunch|dinner|breakfast|nashta|nasta|samosa|pizza|burger|biryani|thali|juice|snacks?|zomato|swiggy|restaurant|dhaba|चाय|खाना|खाने|नाश्ता|समोसा|पिज़्ज़ा|कॉफ़ी|कॉफी|जूस)$/],
  ['grocery', /^(doodh|dudh|milk|sabzi|sabji|ration|grocery|kirana|fruits?|phal|atta|chawal|dal|ande|eggs?|दूध|सब्ज़ी|सब्जी|राशन|फल)$/],
  ['fuel', /^(petrol|diesel|fuel|cng|पेट्रोल|डीजल)$/],
  ['travel', /^(auto|uber|ola|rapido|bus|metro|train|cab|taxi|ticket|flight|toll|ऑटो|बस|मेट्रो|ट्रेन|टैक्सी)$/],
  ['bills', /^(bijli|electricity|bill|recharge|wifi|internet|gas|paani|water-bill|emi|insurance|बिजली|बिल|रिचार्ज)$/],
  ['health', /^(dawai|dawa|medicine|doctor|dentist|hospital|pharmacy|दवाई|दवा|डॉक्टर)$/],
  ['entertainment', /^(movie|film|netflix|spotify|game|games|ott|prime|hotstar|मूवी|फिल्म)$/],
  ['shopping', /^(kapde|kapda|shopping|shoes|jute|amazon|flipkart|myntra|कपड़े|कपड़ा|जूते)$/],
  ['rent', /^(rent|kiraya|kiraaya|किराया)$/],
];
/** "chai" -> food. Unknown words stay as the note and the category is "other". */
export function guessCategory(words: string[]): { category: string; note: string } {
  for (const w of words) for (const [cat, re] of EXPENSE_CATS) if (re.test(w.toLowerCase())) return { category: cat, note: words.join(' ') };
  return { category: 'other', note: words.join(' ') };
}

export type QuickEntry =
  | { kind: 'expense'; amount: number; category: string; note: string }
  | { kind: 'task'; title: string; due?: string; prio?: number; tag?: string }
  | { kind: 'habit'; name: string }
  | { kind: 'note' | 'idea'; text: string }
  | { kind: 'journal'; text: string; mood?: number }
  | { kind: 'pomo'; minutes?: number; rounds?: number; label: string }
  | { kind: 'pomo_stop' };

export const QUICK_HELP = 'Aise bolo: "kharcha 200 chai" | "task report bhejna kal" | "habit water ho gaya" | "note ... #tag" | "idea ... #tag" | "diary aaj ka din accha tha" | "mood 4 thaka hua" | "pomodoro 25" | "pomodoro stop".';
// "k" must touch the number (2k) and nothing may follow it that would make it part of a word, so "200 kapde" stays 200.
const AMT = '(?:₹\\s*|rs\\.?\\s*)?(\\d[\\d,]*(?:\\.\\d+)?k?)(?![a-zA-Z\\d\\u0900-\\u097F])';
const RUPEE_WORD = '(?:rupaye|rupay|rupees|rupee|rs|रुपये|रुपए)?';

const SEE_WORDS = new Set(['dikhao', 'dikha', 'dikhana', 'batao', 'bata', 'show', 'list', 'kholo', 'khol', 'open', 'padho', 'padh', 'dekho', 'check', 'दिखाओ', 'बताओ', 'खोलो', 'पढ़ो']);
const ASK_WORDS = new Set(['pending', 'baaki', 'baki', 'sab', 'all', 'kitne', 'kitna', 'kitni', 'kaun', 'kaunse', 'kya', 'suno', 'सब', 'कितने', 'क्या']);
/** "task dikhao", "note padho", "kaam kya hai": a request to SEE entries, not text to save as a new entry. */
export function asksToSee(rest: string): boolean {
  const tk = rest.toLowerCase().split(/\s+/).filter(Boolean);
  if (!tk.length) return false;
  if (SEE_WORDS.has(tk[0])) return true;
  if (ASK_WORDS.has(tk[0])) return tk.length <= 3;
  return tk.length <= 2 && tk.some((w) => SEE_WORDS.has(w) || ASK_WORDS.has(w));
}

export function parseQuickEntry(input: string): QuickEntry | null {
  // a misspelt first word is standardised ("kharchaa", "खर्चा"); only for an EXPENSE are spoken amounts made digits ("kharcha do sau chai" -> 200). Notes and tasks keep their words.
  const s0 = canonLead(asciiDigits(input).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.!।]+$/, ''));
  const s = /^(?:kharcha|kharch|kharche|spent|spend|expense|खर्चा|खर्च|ख़र्च)\s/i.test(s0) ? spokenNumbers(s0) : s0;
  if (s.length < 3) return null;
  let m: RegExpExecArray | null;

  // pomodoro / focus
  if ((m = /^(?:pomodoro|pomo|पोमोडोरो|focus|फोकस)\s+(?:stop|band|ruko|roko|khatam|रोको|बंद)$/i.exec(s))) return { kind: 'pomo_stop' };
  if ((m = /^(?:pomodoro|pomo|पोमोडोरो|focus|फोकस)(?:\s+(?:shuru|start|chalu|karo|शुरू))*(?:\s+(\d{1,3})(?:\s*(?:min|minute|minutes|मिनट))?)?(?:\s+x\s?(\d))?(?:\s+(.{1,40}))?$/i.exec(s))) {
    return { kind: 'pomo', minutes: m[1] ? Number(m[1]) : undefined, rounds: m[2] ? Number(m[2]) : undefined, label: (m[3] ?? '').trim() };
  }

  // expense: "kharcha 200 chai" / "kharcha chai 200" / "chai pe 20 rupaye kharch kiye"
  if ((m = /^(?:kharcha|kharch|kharche|spent|spend|expense|खर्चा|खर्च|ख़र्च)\s+(.+)$/i.exec(s))) {
    const rest = m[1];
    const lead = new RegExp(`^${AMT}\\s*${RUPEE_WORD}\\s*(.*)$`, 'i').exec(rest);
    if (lead) { const a = parseAmount(lead[1].replace(/\s/g, '')); if (a !== null) return { kind: 'expense', amount: a, ...guessCategory(lead[2].replace(/^(?:ka|ke|ki|pe|par|mein|me)\s+/i, '').split(' ').filter(Boolean)) }; }
    const tail = new RegExp(`^(.*?)\\s+${AMT}\\s*${RUPEE_WORD}$`, 'i').exec(rest);
    if (tail) { const a = parseAmount(tail[2].replace(/\s/g, '')); if (a !== null) return { kind: 'expense', amount: a, ...guessCategory(tail[1].split(' ').filter(Boolean)) }; }
    return null;
  }
  if ((m = new RegExp(`^(.*?)(?:\\s+(?:pe|par|mein|me|ka))?\\s+${AMT}\\s*${RUPEE_WORD}\\s*(?:kharch|kharcha|kharche|खर्च)\\s*(?:kiya|kiye|hua|hue|ho gaya)?$`, 'i').exec(s))) {
    const a = parseAmount(m[2].replace(/\s/g, ''));
    if (a !== null && m[1].trim()) return { kind: 'expense', amount: a, ...guessCategory(m[1].trim().split(' ')) };
  }

  // task
  if ((m = /^(?:task|todo|to-do|टास्क|kaam|काम)(?:\s+(?:add|jodo|likho))?\s+(.+)$/i.exec(s))) {
    if (asksToSee(m[1])) return null;
    const t = parseTaskTokens(m[1]);
    const words = t.title.split(' ');
    const last = (words[words.length - 1] ?? '').toLowerCase();
    if (!t.due && words.length > 1 && ['aaj', 'kal', 'parso', 'आज', 'कल', 'परसों'].includes(last)) { t.due = { 'आज': 'aaj', 'कल': 'kal', 'परसों': 'parso' }[last] ?? last; t.title = words.slice(0, -1).join(' '); }
    return t.title.length >= 2 ? { kind: 'task', ...t } : null;
  }

  // habit: "habit water" / "habit water ho gaya" / "water ho gaya"
  if ((m = /^(?:habit|aadat|आदत)\s+(.+?)(?:\s+(?:ho gaya|ho gayi|done|kar liya|complete))?$/i.exec(s)) && m[1].length >= 2 && !asksToSee(m[1])) return { kind: 'habit', name: m[1] };
  if ((m = /^(.{2,40}?)\s+(?:ho gaya|ho gayi|kar liya|done)$/i.exec(s))) return { kind: 'habit', name: m[1] };

  // notes and ideas
  if ((m = /^(note|नोट|idea|आइडिया|vichar|विचार)\s*(?:karo|likho|:|-)?\s+(.+)$/i.exec(s))) {
    if (asksToSee(m[2])) return null;
    return { kind: /^(idea|आइडिया|vichar|विचार)$/i.test(m[1]) ? 'idea' : 'note', text: m[2] };
  }

  // diary and mood
  if ((m = /^(?:mood|मूड)\s+([1-5])(?:\s+(.+))?$/i.exec(s))) return { kind: 'journal', text: m[2] ?? `Mood ${m[1]}/5`, mood: Number(m[1]) };
  if ((m = /^(?:diary|journal|डायरी)\s+(.+)$/i.exec(s)) && !asksToSee(m[1])) return { kind: 'journal', text: m[1] };
  return null;
}

// ---- smart suggestions: plain comparisons of numbers, no AI
export const pctMore = (now: number, before: number): number => (before > 0 ? Math.round(((now - before) / before) * 100) : 0);
/** Month-end spend if the month continues at the same daily pace. Needs a few days of data to mean anything. */
export function projectMonth(spent: number, dayOfMonth: number, monthDays: number): number | null {
  if (dayOfMonth < 5 || spent <= 0) return null;
  return Math.round((spent / dayOfMonth) * monthDays);
}
