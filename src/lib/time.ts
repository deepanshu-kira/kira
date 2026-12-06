const TZ = 'Asia/Kolkata';

/** "2026-12-01" in IST (used as the daily-counter key). */
export function istDateKey(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function formatIST(ms: number | Date): string {
  const d = typeof ms === 'number' ? new Date(ms) : ms;
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: TZ, weekday: 'long', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true,
    }).format(d) + ' IST'
  );
}

export function nowLine(): string {
  return formatIST(new Date());
}

/** "Mon 01 Dec, 04:00 PM" in IST. */
export function formatISTShort(ms: number | Date): string {
  const d = typeof ms === 'number' ? new Date(ms) : ms;
  return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }).format(d);
}

/** Start (ms) of the IST day `offsetDays` from today; end = start + spanDays days. */
export function istDayRange(offsetDays = 0, spanDays = 1, now: Date = new Date()): { from: number; to: number } {
  const key = istDateKey(now);
  const start = Date.parse(`${key}T00:00:00+05:30`) + offsetDays * 86_400_000;
  return { from: start, to: start + spanDays * 86_400_000 };
}

// v5.11: YouTube's daily quota resets at midnight Pacific Time (not IST), so its counters are keyed by the Pacific date.
const PT = 'America/Los_Angeles';
/** "2026-12-04" in Pacific Time (the key of YouTube's daily quota day). */
export function ptDateKey(d: Date | number = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: PT, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
/** The next moment (ms) a new Pacific day starts: when YouTube's quota counter goes back to zero. Works across daylight-saving changes. */
export function nextPtMidnightMs(now: number = Date.now()): number {
  const today = ptDateKey(now);
  let lo = now, hi = now + 26 * 3_600_000; // a Pacific day is 23 to 25 hours long
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (ptDateKey(mid) === today) lo = mid; else hi = mid;
  }
  return hi;
}
/** "01:30 PM" style clock in IST for a moment (used to say when the YouTube quota resets). */
export function istClock(ms: number): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(ms)).toUpperCase();
}

// ---- v5.14: Boss reads time in 12-hour format (8:30 PM). Everything he SEES uses fmt12; stored values stay 24h "HH:MM" so old data keeps working. ----
/** Minutes since midnight -> "8:30 AM", "12:00 PM", "12:15 AM". Wraps past midnight. */
export function fmt12(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = m % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/**
 * A clock time typed by Boss -> minutes since midnight, or null. Accepts 24h "20:30" / "8:05" AND 12h "8:30 PM", "8pm", "8 p.m.", "12:15am".
 * A bare number ("8") is NOT a time (null), so "kharcha 8 chai" is never mistaken for 8:00.
 */
export function parseClock(input: string): number | null {
  const s = String(input ?? '').trim().toLowerCase();
  const ap = /^(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?\s*m\.?$/.exec(s);
  if (ap) {
    const h = Number(ap[1]), m = Number(ap[2] ?? 0);
    if (h < 1 || h > 12) return null;
    return ((h % 12) + (ap[3] === 'p' ? 12 : 0)) * 60 + m;
  }
  const t = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s);
  return t ? Number(t[1]) * 60 + Number(t[2]) : null;
}

/** The clock of a moment in IST: "11:08 AM". */
export function clock12(ms: number | Date = new Date()): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).format(ms instanceof Date ? ms : new Date(ms)).toUpperCase();
}

/**
 * v5.14.6: the AI sometimes writes an event time with last year (e.g. 2025-12-07 when it is Dec 2026) and the event was created in the past.
 * If the year in an ISO time is older than the current IST year and the same date this year (or next) is still ahead, move it there.
 * Returns the corrected string, or null when nothing needs fixing (or no sensible fix exists).
 */
export function fixStaleYear(iso: string, now: Date = new Date()): string | null {
  const m = /^(\d{4})-(\d{2}-\d{2}T.*)$/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]), cur = Number(istDateKey(now).slice(0, 4));
  if (!(year < cur)) return null;
  for (const y of [cur, cur + 1]) {
    const cand = `${y}-${m[2]}`;
    const t = Date.parse(cand);
    if (Number.isFinite(t) && t >= now.getTime() - 3_600_000) return cand;
  }
  return null;
}
