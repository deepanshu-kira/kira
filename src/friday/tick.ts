import type { Env } from '../types.ts';
import { audit } from '../db.ts';
import { istParts, isMarketOpen, isMailTick, pickDueJob, JOBS, type JobDef } from './schedule.ts';
import { flushHeld, isQuietNow, proactive } from './notify.ts';
import { BRIEFS } from './briefs.ts';
import { pollRules } from './rules.ts';
import { mailWatch } from './mailwatch.ts';
import { sendBackup } from '../app/backup.ts';
import { runDueAutomation } from './autorun.ts';
import { isYtTick, ytWatch } from './ytwatch.ts';
import { ideaOfTheDay, chunkText, researchIdeas } from '../ai/ytlab.ts';
import { isConnected } from '../google/client.ts';
import { dailyHolidayCheck } from './holidaysync.ts';
import { refreshStaleWebFacts } from '../memory/webfacts.ts';

const SETTING_KEYS = [...JOBS.map((j) => `job_${j.name}`), 'job_mail', 'job_rules'];

async function loadSettings(env: Env): Promise<Record<string, string | null>> {
  const { results } = await env.DB.prepare(`SELECT key,value FROM settings WHERE key IN (${SETTING_KEYS.map(() => '?').join(',')})`).bind(...SETTING_KEYS)
    .all<{ key: string; value: string }>();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

async function housekeeping(env: Env, day: string): Promise<void> {
  const old = new Date(Date.parse(`${day}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM rule_fires WHERE day < ?').bind(old),
    env.DB.prepare('DELETE FROM day_ref WHERE day < ?').bind(old),
    env.DB.prepare('DELETE FROM job_runs WHERE day < ?').bind(old),
    env.DB.prepare('DELETE FROM dated_fired WHERE day < ?').bind(old),
    env.DB.prepare("DELETE FROM dated WHERE kind='once' AND day < ?").bind(old),
    env.DB.prepare('DELETE FROM pomo WHERE active=0 AND started_at < ?').bind(Date.now() - 7 * 86_400_000),
    env.DB.prepare('DELETE FROM seen_mail WHERE ts < ?').bind(Date.now() - 7 * 86_400_000),
    env.DB.prepare('DELETE FROM held WHERE ts < ?').bind(Date.now() - 3 * 86_400_000),
    env.DB.prepare("DELETE FROM settings WHERE (key LIKE 'rules_stale_%' OR key LIKE 'g_notice_%') AND key NOT LIKE ?").bind(`%${day}`),
  ]);
}

/** Run one job exactly once per IST day: the INSERT is the claim, so overlapping or repeated ticks cannot double-send. */
async function runJob(env: Env, job: JobDef, day: string, now: number): Promise<boolean> {
  const claim = await env.DB.prepare("INSERT OR IGNORE INTO job_runs(job,day,ts,status) VALUES(?,?,?,'running')").bind(job.name, day, now).run();
  if ((claim.meta.changes ?? 0) !== 1) return false;
  try {
    if (job.name === 'housekeeping') await housekeeping(env, day);
    else if (job.name === 'backup') await sendBackup(env);
    else if (job.name === 'ytlab') { if (await isConnected(env)) await researchIdeas(env, { now }); } // quiet: nothing is sent at night, ideas wait in the bank
    else if (job.name === 'ytidea') {
      if (await isConnected(env)) {
        const r = await ideaOfTheDay(env, { now });
        const parts = chunkText(`Good morning Boss! Aaj ka YouTube idea (${r.kind === 'short' ? 'Short' : 'Long video'}):\n\n${r.text}`);
        for (const part of parts) await proactive(env, 'youtube', part, 'normal');
      }
    }
    else if (job.name === 'webupdate') {
      // plain code: look for the NSE list when it is missing, then re-check at most 2 old web facts. Boss hears about it only when something changed.
      const msg = await dailyHolidayCheck(env, day).catch((e) => { console.error('holiday check failed', String(e).slice(0, 160)); return null; });
      if (msg) await proactive(env, 'friday', msg, 'normal');
      await refreshStaleWebFacts(env, 2, now).catch(() => 0);
    }
    else await proactive(env, `brief:${job.name}`, await BRIEFS[job.name as keyof typeof BRIEFS](env, now), 'normal');
    await env.DB.prepare("UPDATE job_runs SET status='ok' WHERE job=? AND day=?").bind(job.name, day).run();
    await audit(env, `friday_${job.name}`, 'L0', 'ok');
  } catch (e) {
    console.error('friday job failed', job.name, String(e).slice(0, 200));
    await env.DB.prepare("UPDATE job_runs SET status='failed' WHERE job=? AND day=?").bind(job.name, day).run();
    await audit(env, `friday_${job.name}`, 'L0', 'error', String(e));
    if (!job.hidden) await proactive(env, 'friday', `${job.label} nahi ban payi, Boss. ${job.name === 'ytidea' ? 'Bolo "aaj ka idea" to main abhi bana dungi. Niche set nahi hai to bolo: "meri niche ... hai".' : `/brief ${job.name} se dobara maang sakte ho.`}`, 'silent').catch(() => undefined);
  }
  return true;
}

/**
 * FRIDAY, called by the 5-minute dispatcher. Plain code, no AI call.
 * At most ONE heavy thing per tick: a due brief, otherwise (rules poll + mail check). This keeps each
 * invocation well inside the free 50-subrequest limit. Returns what ran (used by tests).
 */
export async function fridayTick(env: Env, now = Date.now()): Promise<string[]> {
  const ran: string[] = [];
  const p = istParts(now);
  if (await flushHeld(env)) ran.push('flush');

  const hol = await env.DB.prepare('SELECT 1 AS x FROM market_holidays WHERE day=?').bind(p.day).first();
  const holidays = new Set(hol ? [p.day] : []);
  const settings = await loadSettings(env);
  const { results } = await env.DB.prepare('SELECT job FROM job_runs WHERE day=?').bind(p.day).all<{ job: string }>();

  const due = pickDueJob(p, holidays, settings, new Set(results.map((r) => r.job)));
  if (due) {
    if (await runJob(env, due.job, p.day, now)) { ran.push(due.job.name); return ran; }
  }
  if (isMarketOpen(p, holidays) && settings.job_rules !== 'off') {
    await pollRules(env).catch((e) => console.error('rules poll failed', String(e).slice(0, 200)));
    ran.push('rules');
  }
  if (isMailTick(p.min) && settings.job_mail !== 'off' && !(await isQuietNow(env, now))) {
    await mailWatch(env).catch((e) => console.error('mail watch failed', String(e).slice(0, 200)));
    ran.push('mail');
  }
  // v5.2: new-upload watcher on its own tick slots (minutes 10-14 and 40-44), so it never shares a tick with a mail check.
  if (isYtTick(p.min) && !isMailTick(p.min) && (await ytWatch(env).catch(() => false))) { ran.push('yt'); return ran; }
  // Mail ticks are the heaviest (several Google calls); an automation waits for the next tick. Never more than one per tick.
  if (!isMailTick(p.min) && (await runDueAutomation(env, p).catch(() => false))) ran.push('automation');
  return ran;
}
