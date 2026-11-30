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
