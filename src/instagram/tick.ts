import type { Env } from '../types.ts';
import { proactive } from '../friday/notify.ts';
import { istParts } from '../friday/schedule.ts';
import { IgNotConnected, refreshTokenIfDue } from './client.ts';
import { runAutoReply, weeklyReport } from './auto.ts';
import { advancePost, duePosts, markStuckPublishing } from './posts.ts';
import { dailyTick } from './daily.ts';
import { noticeTick } from './notice.ts';
import { luckyTick } from './luckydraw.ts';

// Cron hook (every 5 minutes). Idle cost: ONE settings query; nothing else when Instagram is not connected.
// Scheduled posts only exist because Boss confirmed them himself. Replies come from his own rules (plain code, no AI).

export async function igTick(env: Env, now = Date.now()): Promise<void> {
  const { results } = await env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('ig_user','ig_bad','ig_name','ig_auto_reply','ig_auto_hide','ig_daily_on','ig_lucky_on')").all<{ key: string; value: string }>();
  const s: Record<string, string> = Object.fromEntries(results.map((r) => [r.key, r.value]));
  if (!s.ig_user || s.ig_bad === '1') return;
  const log = (what: string) => (e: unknown) => { if (!(e instanceof IgNotConnected)) console.error(`instagram ${what} failed`, String(e).slice(0, 160)); };

  await markStuckPublishing(env, now).catch(log('stuck'));
  if (s.ig_daily_on === '1') await dailyTick(env, now).catch(log('daily')); // v5.18: Boss's daily autopilot switch (prepares at most one post per tick)
  if (s.ig_lucky_on === '1') await luckyTick(env, now).catch(log('lucky')); // v5.24: Boss's weekly lucky draw switch (idle ticks cost one settings read)
  const noticed = await noticeTick(env, now).then(() => true).catch((e) => { log('notice')(e); return false; });
  const due = await duePosts(env, now).catch((e) => { log('queue')(e); return []; });
  for (const p of due.filter((x) => noticed || x.status !== 'queued')) await advancePost(env, p, now).catch(log('post'));

  if (s.ig_auto_reply === '1' || s.ig_auto_hide === '1') await runAutoReply(env, s.ig_name ?? '', now).catch(log('auto reply'));
  await refreshTokenIfDue(env, now);
  await weeklyTick(env, now).catch(log('weekly'));
}

/** Monday 9:00 to 9:30 IST, once (claimed in job_runs first). */
async function weeklyTick(env: Env, now: number): Promise<void> {
  const p = istParts(now);
  if (p.dow !== 1 || p.min < 9 * 60 || p.min >= 9 * 60 + 30) return;
  const claim = await env.DB.prepare("INSERT OR IGNORE INTO job_runs(job,day,ts,status) VALUES('ig_weekly',?,?,'running')").bind(p.day, now).run();
  if ((claim.meta.changes ?? 0) !== 1) return;
  try { await proactive(env, 'instagram', await weeklyReport(env), 'normal'); await env.DB.prepare("UPDATE job_runs SET status='ok' WHERE job='ig_weekly' AND day=?").bind(p.day).run(); }
  catch (e) { await env.DB.prepare("UPDATE job_runs SET status='failed' WHERE job='ig_weekly' AND day=?").bind(p.day).run(); throw e; }
}
