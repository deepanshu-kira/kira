import type { Tool } from '../tools/registry.ts';
import { istDateKey } from '../lib/time.ts';
import { parseDay } from './timeskills.ts';

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Pure logic (unit-tested): is the NSE/BSE equity market open at `now`, and when does it open next? */
export function marketState(now: Date, holidays: Set<string>): { open: boolean; reason: string; minsLeft: number; next: string } {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(now);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  const mins = Number(g('hour')) * 60 + Number(g('minute'));
  const weekend = g('weekday') === 'Sat' || g('weekday') === 'Sun';
  const today = istDateKey(now);
  const holiday = holidays.has(today);
  if (!weekend && !holiday && mins >= 555 && mins < 930) return { open: true, reason: '', minsLeft: 930 - mins, next: '' };
  const t0 = parseDay(today)!;
  let next = '';
  for (let i = 0; i < 14; i++) {
    const d = new Date(t0 + i * 86_400_000), key = d.toISOString().slice(0, 10), w = d.getUTCDay();
    if (w === 0 || w === 6 || holidays.has(key)) continue;
    if (i === 0 && mins >= 555) continue;
    next = i === 0 ? 'aaj 9:15 AM' : `${key} (${WD[w]}) 9:15 AM`; break;
  }
  return { open: false, reason: holiday ? 'aaj holiday' : weekend ? 'weekend' : mins < 555 ? 'khulne se pehle' : 'band ho chuka', minsLeft: 0, next };
}

export const marketStatus: Tool = {
  name: 'skill_market_status', level: 'L0',
  description: 'Is the Indian stock market (NSE/BSE, 9:15 AM - 3:30 PM IST, Mon-Fri, saved holidays excluded) open now? Gives next open time.',
  schema: {},
  run: async (env) => {
    let hol = new Set<string>();
    try { const { results } = await env.DB.prepare('SELECT day FROM market_holidays').all<{ day: string }>(); hol = new Set(results.map((r) => r.day)); } catch { /* table missing: weekends only */ }
    const s = marketState(new Date(), hol);
    return s.open
      ? `Market ABHI KHULA hai (9:15 AM - 3:30 PM). Band hone mein ${Math.floor(s.minsLeft / 60)} ghante ${s.minsLeft % 60} minute.`
      : `Market ABHI BAND hai (${s.reason}). Agla open: ${s.next || 'jald'}. (Saved holiday list ke hisaab se.)`;
  },
};

export const marketTools: Tool[] = [marketStatus];
