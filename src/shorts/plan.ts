// v5.16 Shorts: the weekday themes, mirrored from shorts/config/weekly_plan.json (the Python pipeline reads that file; a test checks the two agree).
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Day = typeof DAYS[number];
export const THEMES: Record<Day, string> = {
  mon: 'Monday .NET Gotcha',
  tue: 'AI Coding Tuesday',
  wed: 'System Design Wednesday',
  thu: 'ASP.NET Core Thursday',
  fri: 'Bug Hunt Friday',
  sat: 'Career Saturday',
  sun: 'Sunday Explained Simply',
};

/** Weekday key of an IST date ("2026-12-16" -> "wed"). */
export function dayOf(istDay: string): Day {
  const d = new Date(`${istDay}T12:00:00+05:30`).getUTCDay(); // 0 = Sunday
  return DAYS[(d + 6) % 7];
}
export const isDay = (s: string): s is Day => (DAYS as readonly string[]).includes(s);
