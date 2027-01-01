// Numbers and the Telegram text for the twice-daily report. Pure: no network.
import type { Finding, IgPost, YtVid } from './rules.ts';
import { median } from './rules.ts';

const DAY = 86_400_000;
export const RUN_HOURS = [9, 21] as const; // IST

export interface YtStats { week: number; views: number; median: number; watchPct: number | null; best: { title: string; views: number; id: string } | null }
export interface IgReel { id: string; ts: number; caption: string; link: string; likes: number; comments: number; reach: number | null; shares: number | null; saved: number | null }
export interface IgStats { followers: number; week: number; reach: number | null; shares: number; saved: number; reelTimes: string[]; reels: IgReel[] }
export interface Snapshot { at: number; ytViews: number | null; ytMedian: number | null; igReach: number | null; followers: number | null }

export function ytStats(v: (YtVid & { title?: string })[], now: number): YtStats {
  const pub = v.filter((x) => x.privacy === 'public' && x.durationSec > 0 && x.durationSec <= 180);
  const pct = pub.map((x) => x.avgPct).filter((x): x is number => typeof x === 'number');
  const best = [...pub].sort((a, b) => b.views - a.views)[0];
  return { week: pub.filter((x) => now - Date.parse(x.publishedAt) < 7 * DAY).length, views: pub.reduce((a, x) => a + x.views, 0), median: Math.round(median(pub.map((x) => x.views))), watchPct: pct.length ? Math.round(median(pct)) : null, best: best ? { title: best.title ?? best.id, views: best.views, id: best.id } : null };
}

export function igStats(posts: (IgPost & { id: string; link?: string })[], followers: number, reelTimes: string[], now: number): IgStats {
  const reach = posts.map((p) => p.reach).filter((x): x is number => typeof x === 'number');
  return {
    followers, week: posts.filter((p) => now - p.ts < 7 * DAY).length, reach: reach.length ? Math.round(median(reach)) : null,
    shares: posts.reduce((a, p) => a + (p.shares ?? 0), 0), saved: posts.reduce((a, p) => a + (p.saved ?? 0), 0), reelTimes,
    reels: posts.filter((p) => p.product === 'REELS').map((p) => ({ id: p.id, ts: p.ts, caption: (p.caption.split('\n')[0] ?? '').slice(0, 80), link: p.link ?? '', likes: p.likes, comments: p.comments, reach: p.reach ?? null, shares: p.shares ?? null, saved: p.saved ?? null })),
  };
}

/** Which run is due now: "2026-12-28 am" / "... pm", or null before 9 AM IST. */
export const runSlot = (day: string, hour: number): string | null => (hour >= RUN_HOURS[1] ? `${day} pm` : hour >= RUN_HOURS[0] ? `${day} am` : null);

const diff = (now: number | null | undefined, was: number | null | undefined): string => (typeof now === 'number' && typeof was === 'number' && now !== was ? ` (${now > was ? '+' : ''}${now - was})` : '');
const n = (x: number | null | undefined): string => (typeof x === 'number' ? String(x) : '-');
const issues = (f: Finding[]): string[] => f.filter((x) => x.level !== 'info').slice(0, 3).map((x) => `- ${x.title}: ${x.todo}`);

/** The one thing to do next, from the reels older than 2 days: build on a hit, else retry the weakest. null = not enough to judge. */
export function nextMove(reels: IgReel[], now: number): string | null {
  const old = reels.filter((x) => x.reach !== null && now - x.ts > 2 * DAY).map((x) => ({ title: x.caption || 'bina caption reel', reach: x.reach as number }));
  if (old.length < 4) return null;
  const mid = median(old.map((x) => x.reach));
  if (mid <= 0) return null;
  const sorted = [...old].sort((a, b) => b.reach - a.reach);
  const top = sorted[0]!, low = sorted[sorted.length - 1]!;
  if (top.reach >= 1.5 * mid) return `"${top.title}" normal se ${(top.reach / mid).toFixed(1)}x chali. Iska Part 2 banao.`;
  if (low.reach <= 0.6 * mid) return `"${low.title}" ruk gayi. Isi topic ko naye pehle 2 second ke saath dobara banao.`;
  return null;
}

export function digest(r: { yt: { findings: Finding[]; stats?: YtStats; error?: string }; ig: { findings: Finding[]; stats?: IgStats; error?: string } }, prev: Snapshot | undefined, made: { why: string }[], now = Date.now()): string {
  const y = r.yt.stats, i = r.ig.stats;
  const out = ['📊 KIRA analytics report', '', 'YouTube Shorts'];
  if (y) out.push(`Pichhle 7 din: ${y.week} Short | Views: ${y.views}${diff(y.views, prev?.ytViews)} | Median: ${y.median}${diff(y.median, prev?.ytMedian)} | Watch: ${y.watchPct === null ? '-' : y.watchPct + '%'}`, ...(y.best ? [`Best: ${y.best.title.slice(0, 70)} (${y.best.views})`] : []));
  out.push(...(r.yt.error ? [`Numbers nahi mile: ${r.yt.error}`] : issues(r.yt.findings)), '', 'Instagram');
  if (i) out.push(`Followers: ${i.followers}${diff(i.followers, prev?.followers)} | Median reach: ${n(i.reach)}${diff(i.reach, prev?.igReach)} | 7 din mein ${i.week} post | Share ${i.shares}, Save ${i.saved}`);
  out.push(...(r.ig.error ? [`Numbers nahi mile: ${r.ig.error}`] : issues(r.ig.findings)));
  const move = i ? nextMove(i.reels, now) : null;
  if (move) out.push('', `🎯 Aaj ka ek kaam: ${move}`, 'Dashboard > Instagram > Winner Machine mein button hai.');
  if (made.length) out.push('', 'KIRA ne badla (Undo dashboard par):', ...made.map((m) => `- ${m.why}`));
  return out.join('\n');
}
