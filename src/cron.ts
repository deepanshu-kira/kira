import type { Env } from './types.ts';
import { isStopped } from './db.ts';
import { proactive } from './friday/notify.ts';
import { fridayTick } from './friday/tick.ts';
import { materializeRecurring } from './life/store.ts';
import { lifeTick } from './life/tick.ts';
import { fitTick } from './fitness/tick.ts';
import { jobsTick } from './jobs/tick.ts';
import { shortsTick } from './shorts/tick.ts';
import { autoPublishTick } from './shorts/auto.ts';
import { igTick } from './instagram/tick.ts';
import { flushReport, growthTick } from './growth/run.ts';
import { expirePending } from './tools/exec.ts';
import { getSetting, setSetting } from './db.ts';
import { healthCheck } from './stockky/client.ts';
import { istDateKey } from './lib/time.ts';
import { alertBoss, tellBoss } from './alert.ts';
import { aiProblems } from './ai/provider.ts';

/**
 * ONE 5-minute dispatcher cron (free plan allows 5 triggers; we use 1).
 * Everything here is plain code - no AI calls. Phase 4: FRIDAY (briefs, rules, mail alerts, quiet hours) runs from fridayTick.
 */
export async function dispatch(env: Env): Promise<void> {
  await expirePending(env).catch((e) => console.error('expire pending failed', String(e).slice(0, 160))); // must never stop reminders
  await housekeeping(env).catch((e) => console.error('housekeeping failed', String(e).slice(0, 160)));
  if (await isStopped(env)) return; // KIRA STOP disables automations
  // A reach report that could not be sent last time goes out first, while this run still has its network calls.
  await flushReport(env).catch((e) => console.error('report retry failed', String(e).slice(0, 160)));
  await watchAi(env).catch((e) => console.error('ai watch failed', String(e).slice(0, 160)));
  await stockkyWatch(env).catch((e) => console.error('stockky watch failed', String(e).slice(0, 200)));

  // Phase 13: copy today's due repeating reminders into `reminders` first, so they ring in this same tick (1 D1 query when nothing is due).
  await materializeRecurring(env).catch((e) => console.error('recurring failed', String(e).slice(0, 160)));

  // Phase 15: "N din pehle" reminders, Pomodoro pings and the birthday-eve ping (1 D1 query when nothing is due).
  await lifeTick(env).catch((e) => console.error('life tick failed', String(e).slice(0, 160)));

  // Phase 16: one gentle evening fitness nudge (only 17:00-22:30 IST, one D1 read; plain code).
  await fitTick(env).catch((e) => console.error('fit tick failed', String(e).slice(0, 160)));

  // v5.16: new job matches, 7-day follow-ups and company replies in Gmail (one D1 read per tick when idle), and the "no Short by 23:30" check (no database work before 23:30).
  await jobsTick(env).catch((e) => console.error('jobs tick failed', String(e).slice(0, 160)));
  await autoPublishTick(env).catch((e) => console.error('shorts auto publish failed', String(e).slice(0, 160)));
  await shortsTick(env).catch((e) => console.error('shorts tick failed', String(e).slice(0, 160)));

  // v5.17 Instagram: due scheduled posts, Boss's own comment-reply rules, token refresh, Monday report (one settings read when Instagram is not connected).
  await igTick(env).catch((e) => console.error('instagram tick failed', String(e).slice(0, 160)));

  // Reach analysis, its bounded fixes and the Telegram report, twice a day (9 AM and 9 PM IST).
  await growthTick(env).catch((e) => console.error('growth tick failed', String(e).slice(0, 160)));

  // Reminders first: they are time-critical and always audible, even in quiet hours (Boss asked for that exact time).
  // At most 8 per tick (the rest follow 5 minutes later) so reminders can never eat the free 50-subrequest budget that briefs need.
  const { results } = await env.DB.prepare('SELECT id,text,due_at FROM reminders WHERE done=0 AND due_at<=? ORDER BY due_at LIMIT 8')
    .bind(Date.now()).all<{ id: number; text: string; due_at: number }>();
  for (const r of results) {
    try {
      const lateMin = Math.round((Date.now() - r.due_at) / 60_000);
      await proactive(env, 'reminder', `Reminder, Boss: ${r.text}${lateMin >= 30 ? ` (${lateMin >= 120 ? Math.round(lateMin / 60) + ' ghante' : lateMin + ' minute'} late, system pehle band tha)` : ''}`, 'urgent');
      await env.DB.prepare('UPDATE reminders SET done=1 WHERE id=?').bind(r.id).run();
    } catch (e) {
      // A failed send leaves this reminder pending (retried next tick) and must not block the other reminders or FRIDAY.
      console.error('reminder send failed', r.id, String(e).slice(0, 160));
    }
  }

  await fridayTick(env).catch((e) => console.error('friday tick failed', String(e).slice(0, 300)));
}

/**
 * Old rows out, at most once an hour (the cron itself runs every 5 minutes, and these tables only need a trim now and then).
 * audit, outbox and pending_actions used to grow forever: they slow the health/brief counts and keep old mail drafts and phone commands for no reason.
 */
const HOUSEKEEPING_EVERY_MS = 3_600_000, DAY = 86_400_000;
export async function housekeeping(env: Env, now = Date.now()): Promise<boolean> {
  if (now - Number((await getSetting(env, 'prune_at')) ?? 0) < HOUSEKEEPING_EVERY_MS) return false;
  await setSetting(env, 'prune_at', String(now)); // claim first: a failure below retries next hour, never in a loop
  const old = (d: number) => now - d * DAY;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM seen_hooks WHERE ts < ?').bind(old(1)),
    env.DB.prepare("DELETE FROM result_chunks WHERE result_id IN (SELECT id FROM results WHERE ts < ? AND kind='file')").bind(old(14)),
    env.DB.prepare("DELETE FROM results WHERE (kind='file' AND ts < ?) OR ts < ?").bind(old(14), old(60)),
    env.DB.prepare('DELETE FROM offline_seen WHERE ts < ?').bind(old(40)),
    env.DB.prepare('DELETE FROM web_cache WHERE ts < ?').bind(old(2)),
    env.DB.prepare('DELETE FROM audit WHERE ts < ?').bind(old(90)),
    env.DB.prepare("DELETE FROM outbox WHERE status IN ('done','failed','expired') AND created_at < ?").bind(old(7)),
    env.DB.prepare("DELETE FROM pending_actions WHERE status IN ('done','failed','rejected','expired') AND created_at < ?").bind(old(30)),
    env.DB.prepare('DELETE FROM ai_usage WHERE day < ?').bind(istDateKey(new Date(old(60)))),
    env.DB.prepare('DELETE FROM ig_comment_seen WHERE ts < ?').bind(old(60)),
    env.DB.prepare("DELETE FROM ig_posts WHERE status IN ('published','failed','cancelled') AND updated_at < ?").bind(old(90)),
    env.DB.prepare("DELETE FROM ig_pool WHERE status IN ('used','skipped') AND (used_at < ? OR created_at < ?)").bind(old(30), old(30)), // waiting ('new') and 'reserved' items are never trimmed here
    env.DB.prepare('DELETE FROM ig_daily WHERE created_at < ?').bind(old(60)),
  ]);
  return true;
}

/** Tell Boss once when Stockky goes down (2 failed checks in a row) and once when it is back. Plain code. */
export async function stockkyWatch(env: Env): Promise<void> {
  if (!env.STOCKKY_BASE_URL) return;
  let ok = false;
  try { ok = (await healthCheck(env)).ok; } catch { return; }
  const fails = Number((await getSetting(env, 'stk_fail')) ?? 0);
  const down = (await getSetting(env, 'stk_down')) === '1';
  if (ok) {
    await setSetting(env, 'stk_fail', '0');
    if (down) { await setSetting(env, 'stk_down', '0'); await proactive(env, 'stockky', 'Stockky wapas online hai, Boss.', 'silent'); }
    return;
  }
  await setSetting(env, 'stk_fail', String(fails + 1));
  if (fails + 1 >= 2 && !down) {
    await setSetting(env, 'stk_down', '1');
    await proactive(env, 'stockky', 'Stockky offline hai Boss. Jab tak wapas nahi aata, main koi aankda nahi bataungi.', 'silent');
  }
}

/**
 * v5.14: every 5 minutes (plain code, no AI call): leaves a heartbeat for the GitHub watchdog, tells Boss on Telegram when NO AI can answer
 * (once every 30 minutes) and when they are back. Reads only the cached AI state (2 D1 reads, no network).
 */
export async function watchAi(env: Env, now = Date.now()): Promise<void> {
  await setSetting(env, 'cron_beat', String(now));
  const { down, problems } = await aiProblems(env);
  const open = (await getSetting(env, 'alert_ai_down_open')) === '1';
  if (down && problems.length) {
    await alertBoss(env, 'ai_down', `Abhi koi bhi AI jawab nahi de sakta:\n${problems.map((p) => `- ${p.text}`).join('\n')}`);
    if (!open) await setSetting(env, 'alert_ai_down_open', '1');
  } else if (!down && open) {
    await setSetting(env, 'alert_ai_down_open', '0');
    await tellBoss(env, 'AI wapas chal gaya. Ab sab theek hai, Boss.');
  }
}
