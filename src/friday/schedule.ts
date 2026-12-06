// Pure time/schedule logic for FRIDAY. No I/O, so it is fully unit-tested.
import { parseClock } from '../lib/time.ts';
// IST has no daylight saving, so plain +05:30 arithmetic is exact.
export const IST_OFFSET_MS = 19_800_000;

export interface IstParts { day: string; dow: number; min: number }

/** IST calendar day (YYYY-MM-DD), weekday (0=Sun..6=Sat) and minutes since 00:00. */
export function istParts(now: number | Date = Date.now()): IstParts {
  const t = new Date((typeof now === 'number' ? now : now.getTime()) + IST_OFFSET_MS);
  return { day: t.toISOString().slice(0, 10), dow: t.getUTCDay(), min: t.getUTCHours() * 60 + t.getUTCMinutes() };
}

/** "08:30" -> 510, and (v5.14) "8:30 PM" / "8pm" -> 1230. Returns null for anything that is not a valid time. */
export function parseHHMM(s: string): number | null { return parseClock(s); }
/** 24h "HH:MM" for STORING a time (settings). To SHOW a time to Boss use fmt12. */
export function fmtHHMM(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

/** Quiet window [start, end) that may wrap past midnight (23:00 -> 07:00). Null bounds = quiet hours off. */
export function inQuiet(min: number, start: number | null, end: number | null): boolean {
  if (start === null || end === null || start === end) return false;
  return start < end ? min >= start && min < end : min >= start || min < end;
}

export const MARKET_OPEN_MIN = 9 * 60 + 15;   // 09:15
export const MARKET_CLOSE_MIN = 15 * 60 + 30; // 15:30

export const isWeekday = (dow: number) => dow >= 1 && dow <= 5;
export const isTradingDay = (p: IstParts, holidays: ReadonlySet<string>) => isWeekday(p.dow) && !holidays.has(p.day);
export function isMarketOpen(p: IstParts, holidays: ReadonlySet<string>): boolean {
  return isTradingDay(p, holidays) && p.min >= MARKET_OPEN_MIN && p.min <= MARKET_CLOSE_MIN;
}

export interface JobDef { name: JobName; label: string; slot: number; tradingOnly: boolean; grace: number; hidden?: boolean; dow?: number }
export type JobName = 'morning' | 'open' | 'close' | 'night' | 'weekly' | 'housekeeping' | 'backup' | 'ytlab' | 'ytidea' | 'webupdate';

/** Slots are IST. A job still runs up to `grace` minutes late (cron hiccup), never later, never twice. */
export const JOBS: JobDef[] = [
  { name: 'morning', label: 'Subah ki brief', slot: 8 * 60 + 30, tradingOnly: false, grace: 40 },
  { name: 'open', label: 'Market khulne se pehle', slot: 9 * 60 + 10, tradingOnly: true, grace: 40 },
  { name: 'close', label: 'Market band hone ke baad', slot: 15 * 60 + 45, tradingOnly: true, grace: 40 },
  { name: 'night', label: 'Raat ka review', slot: 21 * 60 + 30, tradingOnly: false, grace: 60 },
  { name: 'weekly', label: 'Hafte ka review', slot: 20 * 60, tradingOnly: false, grace: 120, dow: 0 }, // Sundays
  { name: 'backup', label: 'Hafte ka backup', slot: 3 * 60 + 30, tradingOnly: false, grace: 120, dow: 0 }, // Sundays
  { name: 'housekeeping', label: 'safai', slot: 3 * 60, tradingOnly: false, grace: 120, hidden: true },
  { name: 'ytlab', label: 'YouTube raat ki research', slot: 60, tradingOnly: false, grace: 180, hidden: true },
  { name: 'ytidea', label: 'Subah ka YouTube idea', slot: 8 * 60, tradingOnly: false, grace: 120 },
  // v5.10: KIRA updates herself from the internet (NSE holiday list, old web facts). Quiet unless something changed.
  { name: 'webupdate', label: 'Web se apne aap update', slot: 5 * 60, tradingOnly: false, grace: 120, hidden: true },
];
export const BRIEF_NAMES = ['morning', 'open', 'close', 'night', 'weekly'] as const;

/** Setting value -> effective slot. 'off' disables, 'HH:MM' overrides, anything else = default. */
export function effectiveSlot(setting: string | null, def: number): number | null {
  if (setting === 'off') return null;
  if (setting) { const m = parseHHMM(setting); if (m !== null) return m; }
  return def;
}

export const jobDue = (slot: number, nowMin: number, grace: number) => nowMin >= slot && nowMin < slot + grace;

/** First job that is due now, enabled, allowed today, and not already claimed. */
export function pickDueJob(
  p: IstParts, holidays: ReadonlySet<string>, settings: Record<string, string | null>, done: ReadonlySet<string>,
): { job: JobDef; slot: number } | null {
  for (const job of JOBS) {
    if (done.has(job.name)) continue;
    if (job.dow !== undefined && job.dow !== p.dow) continue;
    if (job.tradingOnly && !isTradingDay(p, holidays)) continue;
    const slot = effectiveSlot(settings[`job_${job.name}`] ?? null, job.slot);
    if (slot === null) continue;
    if (jobDue(slot, p.min, job.grace)) return { job, slot };
  }
  return null;
}

/** Mail is checked every 15 minutes (every third 5-minute tick). */
export const isMailTick = (min: number) => Math.floor(min / 5) % 3 === 0;

/**
 * The holiday table is typed in by hand (NSE publishes next year's list late in the year), so KIRA must say
 * when it is probably out of date instead of silently treating every day as a trading day.
 * From 1 Dec we need the NEXT year's list; before that, the current year's. Returns the year that is missing, or null.
 */
export function missingHolidayYear(savedDays: readonly string[], today: string): number | null {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const need = month === 12 ? year + 1 : year;
  return savedDays.some((d) => d.startsWith(`${need}-`)) ? null : need;
}
