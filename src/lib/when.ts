// v3.4: Boss says times the Indian way ("kal subah saade 6 baje", "paune do baje", "dedh ghante baad", "shukravar shaam 5 bajkar 10 minute").
// Models get these wrong often (paune/sava/dhai, am/pm, "kal"). This turns the phrase into one exact IST time in plain code.
// It is only a HINT put into the AI prompt (agent.ts); set_reminder and the alarm tools still do their own checks.
import { romanizeCommands, canonicalHinglish, spokenNumbers, wordToNumber } from './lang.ts';
import { formatISTShort } from './time.ts';

export interface WhenHit { iso: string; human: string; assumed: boolean }

const IST = 19_800_000;
const DAY = 86_400_000;
const p2 = (n: number) => String(n).padStart(2, '0');
function isoIst(ms: number): string {
  const d = new Date(ms + IST);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:00+05:30`;
}

const WEEKDAYS: [number, string][] = [
  [1, 'somvar|somwar|monday|mon'], [2, 'mangalvar|mangalwar|tuesday|tue'], [3, 'budhvar|budhwar|wednesday|wed'], [4, 'guruvar|guruwar|brihaspativar|veervar|virvar|thursday|thu'],
  [5, 'shukravar|shukrawar|friday|fri'], [6, 'shanivar|shaniwar|shanivaar|saturday|sat'], [0, 'ravivar|raviwar|itvar|itwar|sunday|sun'],
];
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const MONTH_RE = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec|janvari|farvari|march|april|mai|joon|julai|agast|sitambar|aktubar|navambar|disambar)';
const UNIT_MS: [RegExp, number][] = [[/^(?:second|seconds|sec|secs)$/, 1000], [/^(?:minute|minutes|min|mins)$/, 60_000], [/^(?:ghante|ghanta|ghantey|hour|hours|hr|hrs)$/, 3_600_000], [/^(?:din|day|days)$/, DAY], [/^(?:hafte|hafta|week|weeks)$/, 7 * DAY]];
const FRACTION_WORDS: Record<string, number> = { aadha: 0.5, adha: 0.5, dedh: 1.5, dhai: 2.5, sava: 1.25, pauna: 0.75 };

/** "kal shaam saade 5 baje" -> { iso: '2026-12-05T17:30:00+05:30', ... }. null when there is no clear time in the sentence (or it is about the past). */
export function parseWhen(text: string, now: number = Date.now()): WhenHit | null {
  let t = canonicalHinglish(romanizeCommands(text)).toLowerCase();
  t = spokenNumbers(t, true).replace(/\ba\.?m\.?\b/g, 'am').replace(/\bp\.?m\.?\b/g, 'pm').replace(/\s+/g, ' ');
  // "saade saat baje", "paune do baje": the small number word after a fraction word becomes a digit
  t = t.replace(/\b(saade|sade|sava|paune)\s+([\p{L}\p{M}]+)(?=\s*(?:baje|bje|\b))/gu, (all, f: string, wd: string) => { const n = wordToNumber(wd); return n !== null && n >= 1 && n <= 12 ? `${f} ${n}` : all; });
  // "kal maine 200 kharch kiye", "kal meeting thi": talking about the past, not asking for a time
  if (/\b(?:tha|thi|gaya|gayi|gaye|hua|hui|huye|kiya|kiye|yesterday|kharch kiye)\b/.test(t)) return null;

  const ist = new Date(now + IST);
  const todayMid = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST; // 00:00 IST today as epoch ms
  const todayDow = ist.getUTCDay();
  const at = (dayOff: number, h: number, min = 0) => todayMid + dayOff * DAY + h * 3_600_000 + min * 60_000;

  // 1. "10 minute baad", "dedh ghante baad", "aadha ghanta mein", "in 2 hours", "2 din baad"
  let dayOffset: number | null = null;
  const rel = /(?:\b(in|after)\s+)?(\d+(?:\.\d+)?|aadha|adha|dedh|dhai|sava|pauna)\s*(seconds?|secs?|minutes?|mins?|ghante|ghanta|ghantey|hours?|hrs?|din|days?|hafte|hafta|weeks?)\b\s*(?:ke\s+)?(baad|bad|mein|me|later)?/.exec(t);
  if (rel && (rel[1] || rel[4])) {
    const q = FRACTION_WORDS[rel[2]] ?? Number(rel[2]);
    const unit = UNIT_MS.find(([re]) => re.test(rel[3]));
    if (unit && Number.isFinite(q) && q > 0 && q <= 1000) {
      if (unit[1] >= DAY) dayOffset = Math.round((q * unit[1]) / DAY);
      else {
        const target = Math.ceil((now + Math.round(q * unit[1])) / 60_000) * 60_000;
        return { iso: isoIst(target), human: formatISTShort(target), assumed: false };
      }
    }
  }

  // 2. which day
  let explicitDay = dayOffset !== null;
  if (dayOffset === null) {
    if (/\b(?:parso|parson|day after tomorrow)\b/.test(t)) dayOffset = 2;
    else if (/\b(?:kal|tomorrow|tmrw|tmr)\b/.test(t)) dayOffset = 1;
    else if (/\b(?:aaj|today|tonight|aaj raat)\b/.test(t)) dayOffset = 0;
    if (dayOffset !== null) explicitDay = true;
  }
  if (dayOffset === null) {
    for (const [dow, names] of WEEKDAYS) {
      if (new RegExp(`\\b(?:${names})\\b`).test(t)) {
        let off = (dow - todayDow + 7) % 7;
        if (off === 0) off = 7;
        dayOffset = off; explicitDay = true; break;
      }
    }
  }
  if (dayOffset === null) {
    // "25 december", "december 25", "25 dec ko"
    const md = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE}\\b|\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`).exec(t);
    if (md) {
      const dayNum = Number(md[1] ?? md[4]); const name = (md[2] ?? md[3]).slice(0, 3);
      const mi = MONTHS.indexOf(name === 'mai' ? 'may' : name);
      if (mi >= 0 && dayNum >= 1 && dayNum <= 31) {
        let y = ist.getUTCFullYear();
        let mid = Date.UTC(y, mi, dayNum) - IST;
        if (mid < todayMid) { y += 1; mid = Date.UTC(y, mi, dayNum) - IST; }
        dayOffset = Math.round((mid - todayMid) / DAY); explicitDay = true;
      }
    }
  }

  // 3. part of the day
  const part: 'morning' | 'noon' | 'evening' | 'night' | null =
    /\b(?:subah|morning|savere)\b/.test(t) ? 'morning' : /\b(?:dopahar|afternoon|noon)\b/.test(t) ? 'noon' : /\b(?:shaam|evening|sham)\b/.test(t) ? 'evening' : /\b(?:raat|night|tonight)\b/.test(t) ? 'night' : null;
  const ampm = /\b(\d{1,2})(?::\d{2})?\s*(am|pm)\b/.exec(t)?.[2] ?? null;

  // 4. the clock reading
  let h: number | null = null, min = 0, clock = false;
  let m: RegExpExecArray | null;
  if ((m = /\b(\d{1,2})\s*bajne\s*(?:mein|me)\s*(\d{1,2})\s*(?:minute|min)\b/.exec(t))) { h = Number(m[1]) - 1; min = 60 - Number(m[2]); clock = true; } // "5 bajne mein 10 minute" = 4:50
  else if ((m = /\b(\d{1,2})\s*bajkar\s*(\d{1,2})\s*(?:minute|min)\b/.exec(t))) { h = Number(m[1]); min = Number(m[2]); clock = true; } // "5 bajkar 10 minute" = 5:10
  else if ((m = /\b(saade|sade)\s*(\d{1,2})\s*(?:baje|bje)?\b/.exec(t)) && /\b(?:saade|sade)\s*\d{1,2}\s*(?:baje|bje|am|pm)/.test(t)) { h = Number(m[2]); min = 30; clock = true; }
  else if ((m = /\bsava\s*(\d{1,2})\s*(?:baje|bje)\b/.exec(t))) { h = Number(m[1]); min = 15; clock = true; }
  else if ((m = /\bpaune\s*(\d{1,2})\s*(?:baje|bje)\b/.exec(t))) { h = Number(m[1]) - 1; min = 45; clock = true; }
  else if ((m = /\bdedh\s*(?:baje|bje)\b/.exec(t))) { h = 1; min = 30; clock = true; }
  else if ((m = /\bdhai\s*(?:baje|bje)\b/.exec(t))) { h = 2; min = 30; clock = true; }
  else if ((m = /\b(\d{1,2}):(\d{2})\s*(am|pm)?\s*(?:baje|bje)?\b/.exec(t))) { h = Number(m[1]); min = Number(m[2]); clock = true; }
  else if ((m = /\b(\d{1,2})\s*(am|pm)\b/.exec(t))) { h = Number(m[1]); clock = true; }
  else if ((m = /\b(\d{1,2})\s*(?:baje|bje)\b/.exec(t))) { h = Number(m[1]); clock = true; }
  if (h !== null && (h < 0 || h > 24 || min < 0 || min > 59)) return null;
  if (!clock && !part && dayOffset === null) return null;
  if (!clock && !part) return null; // a bare "kal" or "somvar" is not a time

  let assumed = false;
  let hour: number;
  if (!clock) {
    hour = part === 'morning' ? 8 : part === 'noon' ? 13 : part === 'evening' ? 18 : 21; assumed = true; min = 0;
  } else {
    hour = h as number;
    if (ampm) { if (ampm === 'pm' && hour < 12) hour += 12; else if (ampm === 'am' && hour === 12) hour = 0; }
    else if (hour >= 1 && hour <= 12 && part) {
      if (part === 'morning') { if (hour === 12) hour = 0; }
      else if (part === 'noon') { if (hour < 12) hour += hour <= 6 ? 12 : 0; }
      else if (part === 'evening') { if (hour < 12) hour += 12; }
      else if (part === 'night') { if (hour === 12) hour = 0; else if (hour >= 6) hour += 12; }
    }
  }
  // "raat 12 baje" and "raat 1-5 baje" are after midnight, i.e. the next calendar day
  const afterMidnight = part === 'night' && !ampm && clock && (hour === 0 || (hour >= 1 && hour <= 5));
  const bare = clock && !ampm && !part && (h as number) >= 1 && (h as number) <= 12;
  const dayShift = afterMidnight ? 1 : 0;

  let target: number;
  if (dayOffset === null) {
    if (bare) {
      // "9 baje" with no day or part: the next time that reading comes round, am or pm
      const cands = [(h as number) % 12, ((h as number) % 12) + 12].map((x) => at(0, x, min)).filter((x) => x > now + 30_000);
      if (cands.length) target = Math.min(...cands);
      else { const g = (h as number) === 12 ? 12 : (h as number) <= 6 ? (h as number) + 12 : (h as number); target = at(1, g, min); }
      assumed = true;
    } else {
      const today = at(dayShift, hour, min);
      target = today > now + 30_000 ? today : at(1 + dayShift, hour, min);
    }
  } else {
    if (bare) { hour = (h as number) === 12 ? 12 : (h as number) <= 6 ? (h as number) + 12 : (h as number); assumed = true; }
    target = at(dayOffset + dayShift, hour, min);
  }
  if (explicitDay && dayOffset === 0 && target <= now) return null; // "aaj subah 7 baje" said at 4 pm: nothing sensible to suggest
  return { iso: isoIst(target), human: formatISTShort(target), assumed };
}

/** The prompt line for the AI: the exact time Boss's words mean. '' when the sentence has no time in it. */
export function whenHint(text: string, now: number = Date.now()): string {
  let hit: WhenHit | null = null;
  try { hit = parseWhen(text, now); } catch { hit = null; }
  if (!hit) return '';
  return `TIME HINT: Boss's words mean ${hit.iso} (${hit.human} IST).${hit.assumed ? ' AM/PM or the part of the day was a guess: if it changes the action, confirm in one short question.' : ''} Use this exact time for set_reminder / alarms.`;
}
