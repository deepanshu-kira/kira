import type { Env } from '../types.ts';
import { getSetting, setSetting, audit } from '../db.ts';
import { fetchReadable } from '../ai/share.ts';
import { searchWeb } from '../ai/websearch.ts';
import { istParts } from './schedule.ts';

// v5.10: KIRA fetches the NSE trading-holiday list herself. Plain code, NO AI: page text is parsed with fixed patterns, so a web page cannot
// talk her into anything. Rules:
//  - a date is saved only if it is a weekday of the wanted year and at least TWO different sites list it (one site is enough only for nseindia.com / bseindia.com themselves);
//  - pages that say "tentative / expected / not yet published" are treated as GUESSES: they are never saved on their own, only offered to Boss (/holiday sync apply);
//  - when the real list appears, it replaces the guesses; a list Boss typed himself (/holiday add) is never overwritten.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const mi = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase());

/** Known holiday names, matched near a date. Order matters only for tie-breaks. */
const NAMES: [RegExp, string][] = [
  [/republic day/i, 'Republic Day'], [/maha\s?shivratri|mahashivaratri/i, 'Mahashivratri'], [/holi\b/i, 'Holi'], [/id[- ]?ul[- ]?fitr|ramzan|ramadan|eid[- ]ul[- ]fitr/i, 'Id-Ul-Fitr'],
  [/gudi padwa/i, 'Gudi Padwa'], [/ram\s?navami/i, 'Ram Navami'], [/mahavir/i, 'Mahavir Jayanti'], [/good friday/i, 'Good Friday'], [/ambedkar/i, 'Ambedkar Jayanti'],
  [/maharashtra day/i, 'Maharashtra Day'], [/buddha|bakri|eid[- ]ul[- ]?(zuha|adha)|id[- ]ul[- ]?(zuha|adha)/i, 'Bakri Id'], [/muharram/i, 'Muharram'],
  [/independence day/i, 'Independence Day'], [/ganesh/i, 'Ganesh Chaturthi'], [/gandhi/i, 'Gandhi Jayanti'], [/dussehra|dasara|dasera/i, 'Dussehra'],
  [/laxmi\s?pujan|lakshmi\s?pujan|diwali/i, 'Diwali Laxmi Pujan'], [/balipratipada/i, 'Diwali Balipratipada'], [/guru\s?nanak|gurpurab|prakash/i, 'Guru Nanak Jayanti'], [/christmas/i, 'Christmas'],
];

export interface Parsed { dates: Map<string, string>; tentative: boolean }

/** All date mentions of `year` in the page text -> Map(YYYY-MM-DD -> name). Weekends are dropped (the market is shut anyway). */
export function parseHolidayText(text: string, year: number): Parsed {
  const t = text.replace(/\s+/g, ' ');
  const found: { day: string; at: number; end: number }[] = [];
  const push = (y: number, m: number, d: number, at: number, end: number) => {
    if (y !== year || m < 0 || d < 1 || d > 31) return;
    const dt = new Date(Date.UTC(y, m, d));
    if (dt.getUTCMonth() !== m) return; // 31 Feb etc.
    const dow = dt.getUTCDay(); if (dow === 0 || dow === 6) return;
    found.push({ day: dt.toISOString().slice(0, 10), at, end });
  };
  const mon = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  // 26 January 2027 | 26-Jan-2027 | 26th Jan, 2027
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+${mon}\\.?[,\\s-]+(\\d{4})\\b`, 'gi'))) push(Number(m[3]), mi(m[2]), Number(m[1]), m.index!, m.index! + m[0].length);
  // January 26, 2027 | Jan 26 2027
  for (const m of t.matchAll(new RegExp(`\\b${mon}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi'))) push(Number(m[3]), mi(m[1]), Number(m[2]), m.index!, m.index! + m[0].length);
  // 2027-01-26 | 26/01/2027
  for (const m of t.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) push(Number(m[1]), Number(m[2]) - 1, Number(m[3]), m.index!, m.index! + m[0].length);
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) push(Number(m[3]), Number(m[2]) - 1, Number(m[1]), m.index!, m.index! + m[0].length);

  // Names: tables are date-first ("26-Jan-2027 Republic Day") or name-first ("Republic Day January 26, 2027"). Look at which way most names sit
  // closest to a date, then use only that direction, so a name is never taken from the neighbouring row.
  found.sort((a, b) => a.at - b.at);
  const mentions: { at: number; end: number; name: string }[] = [];
  for (const [re, name] of NAMES) for (const m of t.matchAll(new RegExp(re.source, 'gi'))) mentions.push({ at: m.index!, end: m.index! + m[0].length, name });
  mentions.sort((a, b) => a.at - b.at);
  let dateFirst = 0, nameFirst = 0;
  for (const n of mentions) {
    const prev = [...found].reverse().find((f) => f.end <= n.at), next = found.find((f) => f.at >= n.end);
    const gp = prev ? n.at - prev.end : 1e9, gn = next ? next.at - n.end : 1e9;
    if (Math.min(gp, gn) > 70) continue;
    if (gp <= gn) dateFirst++; else nameFirst++;
  }
  const dates = new Map<string, string>();
  found.forEach((f, k) => {
    let best = '';
    if (dateFirst >= nameFirst) {
      const limit = found[k + 1]?.at ?? t.length;
      best = mentions.find((n) => n.at >= f.end && n.at - f.end <= 70 && n.at < limit)?.name ?? '';
    } else {
      const lo = found[k - 1]?.end ?? 0;
      best = [...mentions].reverse().find((n) => n.end <= f.at && f.at - n.end <= 70 && n.at >= lo)?.name ?? '';
    }
    if (!dates.has(f.day) || (best && !dates.get(f.day))) dates.set(f.day, best);
  });
  const tentative = /\b(tentative|indicative|not (yet )?(been )?(published|released|announced)|yet to (be )?(publish|release|announce)|expected to (publish|release|announce)|estimates?|subject to (confirmation|change))\b/i.test(t);
  return { dates, tentative };
}

const OFFICIAL_HOST = /(^|\.)(nseindia\.com|bseindia\.com)$/i;

/** Where to look. Year-specific pages first, then whatever a web search finds. */
export function holidaySources(year: number): string[] {
  return [
    'https://www.nseindia.com/products-services/equity-market-timings-holidays',
    `https://aliceblueonline.com/stock-market-holidays-${year}`,
    'https://rupeezy.in/share-market-holiday/nse',
    'https://www.angelone.in/nse-holidays',
    'https://www.5paisa.com/stock-market-holidays/nse-holidays',
    `https://www.calendarlabs.com/nse-market-holidays-${year}/`,
  ];
}

export interface SyncResult { year: number; status: 'official' | 'tentative' | 'none' | 'manual' | 'unchanged'; saved: number; sites: string[]; dates: [string, string][]; note: string }

/** Pure decision: which dates are safe to save, given what each site said. */
export function decide(perSite: { host: string; parsed: Parsed }[]): { status: 'official' | 'tentative' | 'none'; dates: [string, string][]; sites: string[] } {
  const pick = (sites: { host: string; parsed: Parsed }[], need: (n: number, hosts: string[]) => boolean) => {
    const count = new Map<string, { n: number; hosts: string[]; name: string }>();
    for (const s of sites) for (const [day, name] of s.parsed.dates) {
      const c = count.get(day) ?? { n: 0, hosts: [], name: '' };
      c.n++; c.hosts.push(s.host); if (!c.name && name) c.name = name; count.set(day, c);
    }
    return [...count.entries()].filter(([, c]) => need(c.n, c.hosts)).map(([d, c]) => [d, c.name || 'Market holiday'] as [string, string]).sort((a, b) => a[0].localeCompare(b[0]));
  };
  const firm = perSite.filter((s) => !s.parsed.tentative && s.parsed.dates.size >= 3);
  const twoSites = new Set(firm.map((s) => s.host)).size >= 2 || firm.some((s) => OFFICIAL_HOST.test(s.host));
  if (firm.length && twoSites) {
    const dates = pick(firm, (n, hosts) => n >= 2 || hosts.some((h) => OFFICIAL_HOST.test(h)));
    if (dates.length >= 6) return { status: 'official', dates, sites: [...new Set(firm.map((s) => s.host))] };
  }
  const guess = perSite.filter((s) => s.parsed.dates.size >= 3);
  if (new Set(guess.map((s) => s.host)).size >= 2) {
    const dates = pick(guess, (n) => n >= 2);
    if (dates.length >= 5) return { status: 'tentative', dates, sites: [...new Set(guess.map((s) => s.host))] };
  }
  return { status: 'none', dates: [], sites: [] };
}

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

async function gather(env: Env, year: number): Promise<{ host: string; parsed: Parsed }[]> {
  const urls = new Set(holidaySources(year));
  // plus what a search finds today (new sites appear, old ones move)
  try { for (const h of (await searchWeb(env, `NSE trading holidays ${year} list`, 5)).hits) if (!/\.pdf(\?|$)/i.test(h.url)) urls.add(h.url); } catch { /* fixed list is enough */ }
  const list = [...urls].slice(0, 9);
  const out = await Promise.allSettled(list.map(async (u) => ({ host: host(u), parsed: parseHolidayText(await fetchReadable(u), year) })));
  return out.filter((r): r is PromiseFulfilledResult<{ host: string; parsed: Parsed }> => r.status === 'fulfilled' && !!r.value.host).map((r) => r.value);
}

export const holidayYearWanted = (today: string): number => Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 11 ? 1 : 0);

/** One run. Saves only what `decide` allows. `apply` (Boss said so) also saves a tentative list, marked "(tentative)". */
export async function syncHolidays(env: Env, o: { year?: number; apply?: boolean; force?: boolean } = {}): Promise<SyncResult> {
  const year = o.year ?? holidayYearWanted(istParts().day);
  const src = await getSetting(env, `holiday_src_${year}`);
  if (src === 'manual' && !o.force) return { year, status: 'manual', saved: 0, sites: [], dates: [], note: `${year} ki list tumne khud likhi hai, main ise nahi badalti. Badalna ho to bolo "holiday list force update karo".` };
  if (src === 'official' && !o.force) return { year, status: 'unchanged', saved: 0, sites: [], dates: [], note: `${year} ki official list pehle se saved hai.` };
  if (!src && !o.force) {
    const had = await env.DB.prepare('SELECT COUNT(*) AS c FROM market_holidays WHERE day LIKE ?').bind(`${year}-%`).first<{ c: number }>();
    if ((had?.c ?? 0) > 0) return { year, status: 'manual', saved: 0, sites: [], dates: [], note: `${year} ke kuch holidays pehle se saved hain (tumne jode the). Unhe badalna ho to bolo "holiday list force update karo".` };
  }

  const d = decide(await gather(env, year));
  if (d.status === 'none') return { year, status: 'none', saved: 0, sites: [], dates: [], note: `${year} ki list abhi kisi bharose ki site par nahi mili (NSE ne shayad abhi publish nahi ki). Main roz dekhti rahungi.` };

  if (d.status === 'tentative') {
    await setSetting(env, `holiday_prop_${year}`, JSON.stringify(d.dates));
    if (!o.apply) return { year, status: 'tentative', saved: 0, sites: d.sites, dates: d.dates, note: `NSE ki official ${year} list abhi nahi aayi. Sirf andaaza mila (${d.sites.join(', ')}). Lagane ke liye bolo "tentative holiday list laga do", official aate hi main khud sahi kar dungi.` };
  }
  // replace what we saved for that year before (never Boss's own rows: those make src 'manual' and returned above)
  const rows = d.dates.map(([day, name]) => env.DB.prepare('INSERT OR REPLACE INTO market_holidays(day,name) VALUES(?,?)').bind(day, d.status === 'tentative' ? `${name} (tentative)`.slice(0, 40) : name.slice(0, 40)));
  await env.DB.batch([env.DB.prepare('DELETE FROM market_holidays WHERE day LIKE ?').bind(`${year}-%`), ...rows]);
  await setSetting(env, `holiday_src_${year}`, d.status);
  await setSetting(env, `holiday_prop_${year}`, '');
  await audit(env, 'holiday_sync', 'L3', 'ok', `${year} ${d.status} ${d.dates.length} dates from ${d.sites.join(',')}`);
  return { year, status: d.status, saved: d.dates.length, sites: d.sites, dates: d.dates, note: d.status === 'official'
    ? `${year} ki list update ho gayi (${d.dates.length} holiday, ${d.sites.join(', ')} se, kam se kam 2 jagah milti-julti).`
    : `${year} ki TENTATIVE list laga di (${d.dates.length} din). NSE ki official list aate hi main ise khud badal dungi.` };
}

export function fmtSync(r: SyncResult): string {
  const list = r.dates.length ? '\n' + r.dates.map(([d, n]) => `${d} ${n}`).join('\n') : '';
  return r.note + list;
}

/** Called by the daily job (plain code). Returns a message for Boss only when something changed or deserves a heads-up (once per day at most). */
export async function dailyHolidayCheck(env: Env, today: string): Promise<string | null> {
  const year = holidayYearWanted(today);
  const src = await getSetting(env, `holiday_src_${year}`);
  if (src === 'official' || src === 'manual') return null;
  const r = await syncHolidays(env, { year }); // unmarked rows already saved for that year count as Boss's own and are left alone (status 'manual')
  if (r.status === 'official') return `Boss, NSE ki ${year} ki holiday list mil gayi aur maine save kar di (${r.saved} din, ${r.sites.join(', ')}). Dekhne ke liye bolo "holiday list dikhao".`;
  if (r.status === 'tentative') {
    const seen = await getSetting(env, `holiday_prop_told_${year}`); const sig = String(r.dates.length);
    if (seen === sig) return null; // told once for this version
    await setSetting(env, `holiday_prop_told_${year}`, sig);
    return `Boss, NSE ne ${year} ki official holiday list abhi nahi di, par ${r.sites.length} sites par andaaza mila (${r.dates.length} din). Bolo "tentative holiday list laga do" to laga dungi, official aate hi khud sahi kar dungi.`;
  }
  return null;
}
