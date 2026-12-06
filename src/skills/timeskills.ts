import type { Tool } from '../tools/registry.ts';
import { istDateKey, parseClock } from '../lib/time.ts';

const WD_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WD_HI = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
const MON_HI = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
const DAY = 86_400_000;

/** "2026-12-02" -> UTC ms, or null if the text or the calendar date is invalid (e.g. 2026-02-31). */
export function parseDay(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d); const dt = new Date(t);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? t : null;
}
const dayName = (t: number) => { const w = new Date(t).getUTCDay(); return `${WD_EN[w]} / ${WD_HI[w]}`; };
const nice = (t: number) => { const d = new Date(t); return `${d.getUTCDate()} ${MON_HI[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const BAD = 'Tareekh YYYY-MM-DD format mein chahiye (jaise 2026-12-25) aur sahi honi chahiye.';

export const dateCalc: Tool = {
  name: 'skill_date_calc', level: 'L0',
  description: 'Date maths in IST, dates YYYY-MM-DD. Only "from": weekday + days from today. "from"+"to": days between. "from"+"add_days": date after N days (negative ok). "from" defaults to today.',
  schema: { from: { type: 'string', maxLen: 10 }, to: { type: 'string', maxLen: 10 }, add_days: { type: 'number' } },
  run: async (_e, a) => {
    const today = parseDay(istDateKey())!;
    const from = a.from ? parseDay(String(a.from)) : today;
    if (from === null) return BAD;
    if (a.to) {
      const to = parseDay(String(a.to)); if (to === null) return BAD;
      const d = Math.round((to - from) / DAY);
      return `${nice(from)} se ${nice(to)} tak: ${Math.abs(d)} din (${Math.floor(Math.abs(d) / 7)} hafte ${Math.abs(d) % 7} din). ${d < 0 ? 'Doosri tareekh pehle ki hai.' : ''}`.trim();
    }
    if (typeof a.add_days === 'number') { const t = from + Math.round(a.add_days) * DAY; return `${nice(from)} ke ${Math.round(a.add_days)} din baad: ${nice(t)}, ${dayName(t)}.`; }
    const d = Math.round((from - today) / DAY);
    return `${nice(from)} = ${dayName(from)}. Aaj se ${d === 0 ? 'aaj hi hai' : d > 0 ? d + ' din baad' : -d + ' din pehle'}.`;
  },
};

export const countdown: Tool = {
  name: 'skill_countdown', level: 'L0',
  description: 'Days left until a date (YYYY-MM-DD): exams, birthdays, festivals, deadlines. Gives days and weeks.',
  schema: { date: { type: 'string', required: true, maxLen: 10 } },
  run: async (_e, a) => {
    const t = parseDay(String(a.date)); if (t === null) return BAD;
    const d = Math.round((t - parseDay(istDateKey())!) / DAY);
    return d === 0 ? `${nice(t)} aaj hi hai.` : d > 0 ? `${nice(t)} (${dayName(t)}) mein ${d} din baaki hain (${Math.floor(d / 7)} hafte ${d % 7} din).` : `${nice(t)} ko ${-d} din ho chuke hain.`;
  },
};

export const ageCalc: Tool = {
  name: 'skill_age_calc', level: 'L0',
  description: 'Exact age (years, months, days) from a birth date YYYY-MM-DD, plus days to next birthday.',
  schema: { birth: { type: 'string', required: true, maxLen: 10 } },
  run: async (_e, a) => {
    const b = parseDay(String(a.birth)); const t = parseDay(istDateKey())!;
    if (b === null) return BAD;
    if (b > t) return 'Janm tareekh aaj se aage hai.';
    const B = new Date(b), T = new Date(t);
    let y = T.getUTCFullYear() - B.getUTCFullYear(), m = T.getUTCMonth() - B.getUTCMonth(), d = T.getUTCDate() - B.getUTCDate();
    if (d < 0) { m--; d += new Date(Date.UTC(T.getUTCFullYear(), T.getUTCMonth(), 0)).getUTCDate(); }
    if (m < 0) { y--; m += 12; }
    let nb = Date.UTC(T.getUTCFullYear(), B.getUTCMonth(), B.getUTCDate()); if (nb < t) nb = Date.UTC(T.getUTCFullYear() + 1, B.getUTCMonth(), B.getUTCDate());
    return `Umr: ${y} saal ${m} mahine ${d} din (kul ${Math.round((t - b) / DAY)} din). Agla birthday ${Math.round((nb - t) / DAY)} din baad.`;
  },
};

const ZONES: Record<string, string> = {
  india: 'Asia/Kolkata', ist: 'Asia/Kolkata', delhi: 'Asia/Kolkata', mumbai: 'Asia/Kolkata', lucknow: 'Asia/Kolkata', london: 'Europe/London', uk: 'Europe/London', paris: 'Europe/Paris', berlin: 'Europe/Berlin', germany: 'Europe/Berlin',
  dubai: 'Asia/Dubai', uae: 'Asia/Dubai', singapore: 'Asia/Singapore', tokyo: 'Asia/Tokyo', japan: 'Asia/Tokyo', china: 'Asia/Shanghai', beijing: 'Asia/Shanghai', hongkong: 'Asia/Hong_Kong', sydney: 'Australia/Sydney', australia: 'Australia/Sydney',
  newyork: 'America/New_York', nyc: 'America/New_York', usa: 'America/New_York', chicago: 'America/Chicago', losangeles: 'America/Los_Angeles', la: 'America/Los_Angeles', sanfrancisco: 'America/Los_Angeles', toronto: 'America/Toronto', moscow: 'Europe/Moscow', karachi: 'Asia/Karachi', dhaka: 'Asia/Dhaka', kathmandu: 'Asia/Kathmandu', utc: 'UTC', gmt: 'UTC', riyadh: 'Asia/Riyadh', saudi: 'Asia/Riyadh',
};
const zoneOf = (p: string) => ZONES[p.toLowerCase().replace(/[^a-z]/g, '')] ?? (p.includes('/') ? p : '');
const fmt = (tz: string, d: Date) => new Intl.DateTimeFormat('en-IN', { timeZone: tz, weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }).format(d);

export const worldTime: Tool = {
  name: 'skill_world_time', level: 'L0',
  description: 'Current time in any big city/country (London, Dubai, New York, Tokyo, Singapore, Sydney...). Name in "place".',
  schema: { place: { type: 'string', required: true, maxLen: 40 } },
  run: async (_e, a) => {
    const tz = zoneOf(String(a.place));
    if (!tz) return `'${a.place}' ka timezone nahi pata. Bade shehar ya desh ka naam batao.`;
    try { return `${a.place}: ${fmt(tz, new Date())} (${tz})`; } catch { return 'Timezone galat hai.'; }
  },
};

export const timeConvert: Tool = {
  name: 'skill_time_convert', level: 'L0',
  description: 'Convert a clock time between places, e.g. 21:30 in New York to India. time "21:30" or "9:30 PM", from_place, to_place. Uses today\'s date.',
  schema: { time: { type: 'string', required: true, maxLen: 10 }, from_place: { type: 'string', required: true, maxLen: 40 }, to_place: { type: 'string', required: true, maxLen: 40 } },
  run: async (_e, a) => {
    const pc = parseClock(String(a.time)); const m = pc === null ? null : [String(a.time), String(Math.floor(pc / 60)), String(pc % 60)]; const fz = zoneOf(String(a.from_place)), tz = zoneOf(String(a.to_place));
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return 'Time aise do: 9:30 PM (ya 21:30).';
    if (!fz || !tz) return 'Shehar ya desh ka naam pehchana nahi gaya.';
    try {
      const [y, mo, d] = istDateKey().split('-').map(Number);
      const guess = Date.UTC(y, mo - 1, d, Number(m[1]), Number(m[2]));
      const asIn = (zone: string, ms: number) => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)); const g = (t: string) => Number(p.find((x) => x.type === t)!.value); return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')); };
      const real = guess - (asIn(fz, guess) - guess);
      return `${a.time} ${a.from_place} = ${fmt(tz, new Date(real))} ${a.to_place}.`;
    } catch { return 'Time convert nahi ho paya.'; }
  },
};
