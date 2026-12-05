import type { Env } from '../types.ts';
import { missingHolidayYear } from './schedule.ts';

/** One warning line when the saved market-holiday list does not yet cover the year we need; otherwise null. */
export async function holidayWarning(env: Env, today: string): Promise<string | null> {
  const { results } = await env.DB.prepare('SELECT day FROM market_holidays').all<{ day: string }>();
  const y = missingHolidayYear(results.map((r) => r.day), today);
  if (y === null) return null;
  return `⚠ ${y} ki market holiday list saved nahi hai. Jab tak nahi jodte, KIRA har weekday ko trading din maanegi (holiday par bhi rules/briefs chalenge). Main roz NSE ki list internet par dhoondhti hoon aur milte hi khud save kar dungi; abhi karni ho to bolo "holiday list update karo". Khud jodni ho: /holiday add ${y}-MM-DD Naam`;
}
