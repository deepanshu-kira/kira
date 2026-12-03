// Phase 15 cron hook: sends the Pomodoro pings, the "N din pehle" reminders and the evening-before birthday ping.
// Kept apart from extras.ts (pure data) because it needs Telegram (proactive), and the dashboard snapshot must not pull Telegram in.
import type { Env } from '../types.ts';
import { getSetting } from '../db.ts';
import { istParts } from '../friday/schedule.ts';
import { proactive } from '../friday/notify.ts';
import { changed, clip, logMetric, upcomingBirthdays } from './store.ts';
import { breakFor, dueHabitNudges, focusToday, materializeDated, type PomoRow } from './extras.ts';

/** Moves a finished phase on and sends the ping. The state is advanced FIRST (compare-and-set), so a repeated tick cannot ping twice. */
export async function pomoAdvance(env: Env, now = Date.now()): Promise<boolean> {
  const r = await env.DB.prepare('SELECT id,label,phase,end_at,work_min,break_min,round,rounds FROM pomo WHERE active=1 AND end_at<=? ORDER BY id LIMIT 1').bind(now).first<PomoRow>();
  if (!r) return false;
  const name = r.label ? ` (${r.label})` : '';
  let text: string;
  if (r.phase === 'focus') {
    const br = breakFor(r.round, r.rounds);
    const upd = br === 0
      ? env.DB.prepare('UPDATE pomo SET active=0 WHERE id=? AND phase=? AND end_at=? AND active=1').bind(r.id, r.phase, r.end_at)
      : env.DB.prepare("UPDATE pomo SET phase='break', break_min=?, end_at=? WHERE id=? AND phase='focus' AND end_at=? AND active=1").bind(br, now + br * 60_000, r.id, r.end_at);
    if (!changed(await upd.run())) return false;
    await logMetric(env, { name: 'focus', value: r.work_min, unit: 'min' }, now).catch((e) => console.error('focus log failed', String(e).slice(0, 120)));
    const total = await focusToday(env, now);
    text = br === 0
      ? `🍅 Pomodoro poora${name}! ${r.rounds} round, aaj ka focus ${total} min. Shabaash Boss, ab lamba break lo.`
      : `🍅 Round ${r.round}/${r.rounds} poora${name}! ${br} min break lo (paani piyo, thoda chalo). Break ke baad ping aayegi. Aaj ka focus ${total} min.`;
  } else {
    const upd = await env.DB.prepare("UPDATE pomo SET phase='focus', round=round+1, end_at=? WHERE id=? AND phase='break' AND end_at=? AND active=1").bind(now + r.work_min * 60_000, r.id, r.end_at).run();
    if (!changed(upd)) return false;
    text = `🍅 Break khatam${name}. Round ${r.round + 1}/${r.rounds} shuru: ${r.work_min} min focus.`;
  }
  await proactive(env, 'pomodoro', text, 'urgent');
  return true;
}

// ================================================================ birthday eve ping (the morning brief already shows birthdays; this one is the evening-before nudge)
export async function birthdayEve(env: Env, now = Date.now()): Promise<boolean> {
  if ((await getSetting(env, 'pref_bday_ping')) === 'off') return false;
  const tomorrow = (await upcomingBirthdays(env, now, 1)).filter((b) => b.days === 1);
  if (!tomorrow.length) return false;
  const names = tomorrow.map((b) => `${clip(b.name, 40)}${b.turns ? ` (${b.turns} saal)` : ''}`).join(', ');
  await proactive(env, 'birthday', `🎂 Kal ${names} ka janamdin hai, Boss. Wish ya gift ka plan abhi bana lo.`, 'normal');
  return true;
}

/**
 * Called by the 5-minute cron. One combined query tells what (if anything) is due, so an idle tick costs a single D1 read.
 * Each part is isolated: one failing never blocks the others or the reminders after it.
 */
export async function lifeTick(env: Env, now = Date.now()): Promise<string[]> {
  const p = istParts(now);
  const s = await env.DB.prepare(
    "SELECT (SELECT COUNT(*) FROM pomo WHERE active=1 AND end_at<=?1) pm, (SELECT COUNT(*) FROM dated WHERE active=1) dt, (SELECT COUNT(*) FROM job_runs WHERE job='bdayping' AND day=?2) bp, (SELECT COUNT(*) FROM habit_nudge) hn",
  ).bind(now, p.day).first<{ pm: number; dt: number; bp: number; hn: number }>();
  const ran: string[] = [];
  if (!s) return ran;
  if (s.pm) { try { if (await pomoAdvance(env, now)) ran.push('pomo'); } catch (e) { console.error('pomo failed', String(e).slice(0, 160)); } }
  if (s.dt) { try { if (await materializeDated(env, now)) ran.push('dated'); } catch (e) { console.error('dated failed', String(e).slice(0, 160)); } }
  if (s.hn) {
    try { const texts = await dueHabitNudges(env, now); for (const t of texts) await proactive(env, 'habit', t, 'normal'); if (texts.length) ran.push('habit'); }
    catch (e) { console.error('habit nudge failed', String(e).slice(0, 160)); }
  }
  if (!s.bp && p.min >= 18 * 60) {
    try {
      const claim = await env.DB.prepare("INSERT OR IGNORE INTO job_runs(job,day,ts,status) VALUES('bdayping',?,?,'ok')").bind(p.day, now).run();
      if (changed(claim) && (await birthdayEve(env, now))) ran.push('bdayping');
    } catch (e) { console.error('bday ping failed', String(e).slice(0, 160)); }
  }
  return ran;
}
