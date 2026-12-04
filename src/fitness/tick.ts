// Phase 16 cron hook: ONE gentle evening nudge when fitness tasks are still open. Plain code, no AI.
// The 5-minute cron only does any D1 work between 17:00 and 22:00 IST, and then a single combined read; the claim (INSERT) happens BEFORE the ping so it can never go out twice.
import type { Env } from '../types.ts';
import { istParts } from '../friday/schedule.ts';
import { proactive } from '../friday/notify.ts';
import { changed } from '../life/store.ts';
import { hhmm } from '../life/logic.ts';
import { dayView } from './store.ts';

export async function fitTick(env: Env, now = Date.now()): Promise<boolean> {
  const p = istParts(now);
  if (p.min < 17 * 60 || p.min >= 22 * 60 + 30) return false;
  const s = await env.DB.prepare(
    "SELECT (SELECT COUNT(*) FROM fit_state) fs, (SELECT COUNT(*) FROM job_runs WHERE job='fitnudge' AND day=?1) jr, (SELECT value FROM settings WHERE key='pref_fit_nudge') pv",
  ).bind(p.day).first<{ fs: number; jr: number; pv: string | null }>();
  if (!s || !s.fs || s.jr) return false;
  if (s.pv === 'off') return false;
  const slot = (s.pv ? hhmm(s.pv) : null) ?? 19 * 60 + 30;
  if (p.min < slot || p.min >= slot + 30) return false;
  const claim = await env.DB.prepare("INSERT OR IGNORE INTO job_runs(job,day,ts,status) VALUES('fitnudge',?,?,'ok')").bind(p.day, now).run();
  if (!changed(claim)) return false;
  const v = await dayView(env, p.day);
  if (!v?.hasPlan) return false;
  const left = v.tasks.filter((t) => !t.d);
  if (!left.length) return false;
  const bits = [`${v.tasks.length - left.length}/${v.tasks.length} kaam ho chuke`, `paani ${v.water}/${v.waterGoal}`];
  await proactive(env, 'fitness', `💪 Boss, aaj ke fitness kaam: ${bits.join(', ')}. Baaki: ${left.slice(0, 3).map((t) => t.t).join(' | ')}${left.length > 3 ? ` (+${left.length - 3})` : ''}. Bolo to main tick kar dungi, ya app mein kar lo.`, 'normal');
  return true;
}
