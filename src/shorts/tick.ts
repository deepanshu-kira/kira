import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';
import { alertBoss } from '../alert.ts';
import { istDateKey } from '../lib/time.ts';
import { istParts } from '../friday/schedule.ts';
import { THEMES, dayOf } from './plan.ts';
import { todaysShort } from './store.ts';

// v5.16 Shorts watchdog (plain code, from the existing 5-minute cron): the workflow tries at 19:00, 21:00 and 23:00 IST.
// If there is still no Short at 23:30, tell Boss once. It only runs once the first real Short exists (so it never nags before setup),
// and "/short watch off" turns it off. Before 23:30 this does no database work at all.
export const WATCH_AFTER_MIN = 23 * 60 + 30;

export async function shortsTick(env: Env, now = Date.now()): Promise<boolean> {
  if (istParts(now).min < WATCH_AFTER_MIN) return false;
  const today = istDateKey(new Date(now));
  if ((await getSetting(env, 'shorts_miss_day')) === today || (await getSetting(env, 'shorts_watch')) === 'off') return false;
  await setSetting(env, 'shorts_miss_day', today); // once a day
  const ever = await env.DB.prepare('SELECT COUNT(*) AS n FROM shorts WHERE dry_run=0').first<{ n: number }>();
  if (!ever?.n || (await todaysShort(env, now))) return false;
  await alertBoss(env, 'short_missing', `Aaj ka Short (${THEMES[dayOf(today)]}) abhi tak nahi bana, Boss. GitHub > Actions > "Daily YouTube Short" ka log dekho, ya "/short now" bhejo.`, { force: true });
  return true;
}
