import type { Env } from '../types.ts';
import { audit, getSetting, setSetting } from '../db.ts';
import { sendReport } from '../alert.ts';
import { digest, igStats, runSlot, ytStats, type IgStats, type Snapshot, type YtStats } from './digest.ts';
import { analyticsQuery, myUploads } from '../google/ytx.ts';
import { igMedia, igMediaInsights, igProfile } from '../instagram/api.ts';
import { dailyCfg } from '../instagram/daily.ts';
import { igStatus } from '../instagram/client.ts';
import { friendlyError } from '../tools/errors.ts';
import { istDateKey } from '../lib/time.ts';
import { analyzeIg, analyzeYt, COOLDOWN_MS, istHour, type Finding, type IgPost, type YtVid } from './rules.ts';

export interface Change { at: number; platform: 'yt' | 'ig'; key: string; from: string | null; to: string; why: string; undone?: boolean }
export interface Part<S = unknown> { findings: Finding[]; stats?: S; error?: string }
export interface Report { at: number; yt: Part<YtStats>; ig: Part<IgStats> }

const load = async <T>(env: Env, key: string, fallback: T): Promise<T> => { try { return JSON.parse((await getSetting(env, key)) || '') as T; } catch { return fallback; } };
export const changes = (env: Env): Promise<Change[]> => load<Change[]>(env, 'growth_log', []);
export const autoOn = async (env: Env): Promise<boolean> => (await getSetting(env, 'growth_auto')) !== 'off';

/** What the GitHub Short pipeline reads (GET /ingest/tune). */
export async function tuning(env: Env): Promise<{ seconds?: number; hook?: boolean; cta?: boolean }> {
  const s = Number(await getSetting(env, 'tune_short_seconds'));
  return { ...(s >= 25 && s <= 45 ? { seconds: s } : {}), ...((await getSetting(env, 'tune_hook')) === 'strong' ? { hook: true } : {}), ...((await getSetting(env, 'tune_cta')) === 'strong' ? { cta: true } : {}) };
}

async function youtube(env: Env, now: number): Promise<Part<YtStats>> {
  const vids: (YtVid & { title?: string })[] = (await myUploads(env, 30)).map((v) => ({ id: v.id, title: v.title, publishedAt: v.publishedAt, privacy: v.privacy, durationSec: v.durationSec, views: v.views, likes: v.likes, comments: v.comments }));
  try { // watch % and engaged views; without the Analytics permission the other checks still run
    const q = (metrics: string) => analyticsQuery(env, { start: now - 90 * 86_400_000, end: now, metrics, dimensions: 'video', sort: '-views', max: 50 });
    let r = await q('views,averageViewPercentage,engagedViews');
    if (!r.rows.length) r = await q('views,averageViewPercentage');
    for (const row of r.rows) {
      const v = vids.find((x) => x.id === String(row[0]));
      if (!v) continue;
      v.avgPct = Number(row[2]);
      // the ratio must use views from the same report (the public counter is newer)
      if (row.length > 3 && Number(row[1]) > 0) v.engaged = (Number(row[3]) / Number(row[1])) * v.views;
    }
  } catch (e) { console.error('growth: analytics', String(e).slice(0, 160)); }
  const slots = ((await getSetting(env, 'shorts_slots')) || '13:00,19:00').split(',').map((x) => x.trim()).filter(Boolean);
  return { findings: analyzeYt(vids, { seconds: Number(await getSetting(env, 'tune_short_seconds')) || 35, slots }, now), stats: ytStats(vids, now) };
}

async function instagram(env: Env, now: number): Promise<Part<IgStats>> {
  if (!(await igStatus(env)).connected) return { findings: [{ id: 'ig_off', level: 'info', title: 'Instagram juda nahi hai', why: 'Numbers nahi mil sakte.', todo: 'Instagram > Account se jodo.' }] };
  const cfg = await dailyCfg(env);
  const [profile, media] = await Promise.all([igProfile(env), igMedia(env, 14)]); // 14: the free plan limits calls per run
  const posts: (IgPost & { id: string; link?: string })[] = [];
  for (const m of media) {
    const i = await igMediaInsights(env, m.id);
    posts.push({ id: m.id, link: m.link, ts: typeof m.ts === 'number' ? m.ts : Date.parse(String(m.ts)), product: m.product, caption: m.caption, likes: m.likes, comments: m.comments, reach: i.reach, shares: i.shares, saved: i.saved });
  }
  return { findings: analyzeIg(posts, { on: cfg.on, reels: cfg.reels, reelTimes: cfg.reelTimes, followers: profile.followers }, now), stats: igStats(posts, profile.followers, cfg.reelTimes, now) };
}

/** At most one change per platform per run, and one per setting per COOLDOWN. */
async function apply(env: Env, report: Report, now: number): Promise<Change[]> {
  const log = await changes(env), made: Change[] = [];
  for (const platform of ['yt', 'ig'] as const) {
    const f = report[platform].findings.find((x) => x.fix && !log.some((c) => c.key === x.fix!.key && now - c.at < COOLDOWN_MS));
    if (!f?.fix) continue;
    const { key, to } = f.fix, from = await getSetting(env, key);
    if (from === to) continue;
    await setSetting(env, key, to);
    if (key === 'ig_daily_reels') { // counts are only read when the plan version says they are Boss's own
      const cfg = await dailyCfg(env);
      if ((await getSetting(env, 'ig_daily_plan_v')) !== '2') { await setSetting(env, 'ig_daily_photos', String(cfg.photos)); await setSetting(env, 'ig_daily_reels', to); await setSetting(env, 'ig_daily_plan_v', '2'); }
    }
    made.push({ at: now, platform, key, from, to, why: f.title });
    await audit(env, 'growth_fix', 'L2', 'ok', `${key}: ${from ?? 'default'} -> ${to}`);
  }
  if (made.length) await setSetting(env, 'growth_log', JSON.stringify([...made, ...log].slice(0, 40)));
  return made;
}

export const history = (env: Env): Promise<Snapshot[]> => load<Snapshot[]>(env, 'growth_history', []);

export async function runGrowth(env: Env, now = Date.now()): Promise<{ report: Report; made: Change[]; sent: boolean }> {
  const part = async <S>(fn: () => Promise<Part<S>>): Promise<Part<S>> => {
    try { return await fn(); } catch (e) { return { findings: [], error: friendlyError(e) ?? 'Numbers nahi mil paye.' }; }
  };
  const report: Report = { at: now, yt: await part(() => youtube(env, now)), ig: await part(() => instagram(env, now)) };
  await setSetting(env, 'growth_report', JSON.stringify(report));
  const made = (await autoOn(env)) ? await apply(env, report, now) : [];
  const past = await history(env), y = report.yt.stats, i = report.ig.stats;
  const snap: Snapshot = { at: now, ytViews: y?.views ?? null, ytMedian: y?.median ?? null, igReach: i?.reach ?? null, followers: i?.followers ?? null };
  await setSetting(env, 'growth_history', JSON.stringify([snap, ...past].slice(0, 28))); // two weeks
  const sent = await sendReport(env, digest(report, past[0], made));
  return { report, made, sent };
}

export async function undo(env: Env, at: number, key: string): Promise<boolean> {
  const log = await changes(env), c = log.find((x) => x.at === at && x.key === key && !x.undone);
  if (!c || (await getSetting(env, key)) !== c.to) return false; // changed by hand since: leave it alone
  if (c.from === null) await env.DB.prepare('DELETE FROM settings WHERE key=?').bind(key).run();
  else await setSetting(env, key, c.from);
  c.undone = true;
  await setSetting(env, 'growth_log', JSON.stringify(log));
  return true;
}

export const report = (env: Env): Promise<Report | null> => load<Report | null>(env, 'growth_report', null);

/** Twice a day: after 9 AM and after 9 PM IST. */
export async function growthTick(env: Env, now = Date.now()): Promise<void> {
  const slot = runSlot(istDateKey(new Date(now)), istHour(now));
  if (!slot || (await getSetting(env, 'growth_day')) === slot) return;
  await setSetting(env, 'growth_day', slot);
  await runGrowth(env, now);
}
