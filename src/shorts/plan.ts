// v5.16 Shorts: the weekday themes, mirrored from shorts/config/weekly_plan.json (the Python pipeline reads that file; a test checks the two agree).
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Day = typeof DAYS[number];
export const THEMES: Record<Day, string> = {
  mon: 'Marvel Theory Monday',
  tue: 'Secret Details Tuesday',
  wed: 'DC Lore Wednesday',
  thu: 'Trending Thursday',
  fri: 'Power Scaling Friday',
  sat: 'Secret Objects Saturday',
  sun: 'Origin Story Sunday',
};

/** On-demand trending Shorts are recorded with this theme (shorts/config/weekly_plan.json "trending"); they are extras and never count as the day's Short. */
export const TRENDING_THEME = 'Trending Now';

/** Weekday key of an IST date ("2026-12-16" -> "wed"). */
export function dayOf(istDay: string): Day {
  const d = new Date(`${istDay}T12:00:00+05:30`).getUTCDay(); // 0 = Sunday
  return DAYS[(d + 6) % 7];
}
export const isDay = (s: string): s is Day => (DAYS as readonly string[]).includes(s);
