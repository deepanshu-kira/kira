import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';
import { clip } from '../life/store.ts';
import { ldReady, saCall } from './luckydraw.ts';

// v5.24 WEBSITE LIVE. KIRA reads what is running on the ScaleAra website right now (sale, plans and prices, approved reviews, work, this week's lucky draw) from
// GET /api/kira/site (Bearer SCALEARA_KEY) and gives it to the reel writer as a DATA block, so some reels are about what is really live today.
// It also notices CHANGES since the last "site" reel (new offer, price change, new review, new winner...) and, while a lucky draw is open, asks for a lucky draw reel
// about once every 30 hours. Everything is plain code (no AI call here). The text is public website data written by Boss, but it still only goes into tool-less calls.

export interface SitePlan { name: string; price: number; mrp: number; period: string; extra: string }
export interface SiteDraw { on: boolean; week: string; prize: string; closesAt: number; entries: number; reel: string; lastWinner: { week: string; name: string; biz: string; at: number } | null }
export interface SiteSnap { at: number; sale: { active: boolean; off: number }; plans: SitePlan[]; reviews: { count: number; latest: { quote: string; name: string; business: string; rating: number }[] }; work: string[]; draw: SiteDraw | null }
export interface Live { text: string; pillar: 'luckydraw' | 'site' | null; snap: SiteSnap; changes: string[] }

const TTL = 30 * 60_000, LUCKY_EVERY = 30 * 3_600_000, SITE_EVERY = 24 * 3_600_000;
const inr = (n: number): string => '₹' + Math.round(n).toLocaleString('en-IN');
const when = (ms: number): string => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const t = (s: unknown, n: number): string => clip(String(s ?? '').replace(/https?:\/\/\S+|@\w+/g, ' ').replace(/\s+/g, ' ').trim(), n);

/** Plain-words list of what changed between two snapshots (empty when there is no earlier one: the first run is not "news"). */
export function snapDiff(prev: SiteSnap | null, cur: SiteSnap): string[] {
  if (!prev) return [];
  const out: string[] = [];
  if (cur.sale.active && !prev.sale.active) out.push(`a ${cur.sale.off}% OFF sale just started`);
  if (!cur.sale.active && prev.sale.active) out.push('the sale has ended');
  const before = new Map(prev.plans.map((p) => [p.name, p]));
  for (const p of cur.plans) {
    const o = before.get(p.name);
    if (!o) out.push(`new plan: ${p.name} at ${inr(p.price)}`);
    else if (o.price !== p.price) out.push(`${p.name} price is now ${inr(p.price)}`);
  }
  if (cur.reviews.count > prev.reviews.count) out.push('a new client review was added');
  const had = new Set(prev.work);
  for (const w of cur.work) if (!had.has(w)) out.push(`new work added: ${t(w, 40)}`);
  const a = prev.draw, b = cur.draw;
  if (b && (!a || a.week !== b.week)) out.push('a new weekly lucky draw started');
  if (b?.lastWinner && b.lastWinner.week !== a?.lastWinner?.week) out.push(`this week's lucky draw winner was announced (${t(b.lastWinner.name, 30)})`);
  return out.slice(0, 8);
}

export function siteText(s: SiteSnap, changes: string[], now: number): string {
  const L: string[] = ['LIVE ON scaleara.in RIGHT NOW (facts from our own website; use only these):'];
  if (s.sale.active) L.push(`- New Year Sale: flat ${s.sale.off}% OFF on plans, "sale ending soon".`);
  const plans = s.plans.slice(0, 8).map((p) => `${t(p.name, 30)} ${inr(p.price)}${p.mrp ? ` (was ${inr(p.mrp)})` : ''} ${t(p.period, 16)}`);
  if (plans.length) L.push(`- Plans: ${plans.join('; ')}.`);
  const d = s.draw;
  if (d?.on) L.push(`- Weekly lucky draw: ${t(d.prize, 120)}. Free entry, no purchase. Closes ${when(d.closesAt)} IST${d.closesAt < now ? ' (closed, winner being picked)' : ''}. Entry form: website page /lucky-draw (link in bio).${d.lastWinner ? ` Last winner: ${t(d.lastWinner.name, 30)}${d.lastWinner.biz ? ', ' + t(d.lastWinner.biz, 40) : ''}.` : ''}`);
  if (s.reviews.count) L.push(`- ${s.reviews.count} real client review${s.reviews.count > 1 ? 's' : ''} on the site. Latest from ${t(s.reviews.latest.at(-1)?.business || s.reviews.latest.at(-1)?.name, 50)}.`);
  if (s.work.length) L.push(`- Selected work: ${s.work.slice(0, 5).map((w) => t(w, 40)).join(', ')}.`);
  if (changes.length) L.push(`NEW SINCE THE LAST WEBSITE REEL: ${changes.join('; ')}.`);
  return L.join('\n').slice(0, 1500);
}

async function snapshot(env: Env, now: number): Promise<SiteSnap | null> {
  try {
    const hit = JSON.parse((await getSetting(env, 'ig_site_live')) || 'null') as { at: number; snap: SiteSnap } | null;
    if (hit && now - hit.at < TTL && hit.snap?.plans) return hit.snap;
  } catch { /* a bad cached value is ignored */ }
  const snap = (await saCall(env, 'GET', '/api/kira/site')) as SiteSnap;
  if (!snap || !Array.isArray(snap.plans)) throw new Error('site answer galat');
  await setSetting(env, 'ig_site_live', JSON.stringify({ at: now, snap })).catch(() => undefined);
  return snap;
}

/** Never throws: with the website not connected (or down) the reels are simply made without this block. */
export async function siteLive(env: Env, now = Date.now()): Promise<Live | null> {
  if (!ldReady(env)) return null;
  try {
    const snap = await snapshot(env, now);
    if (!snap) return null;
    let seen: SiteSnap | null = null;
    try { seen = JSON.parse((await getSetting(env, 'ig_site_seen')) || 'null'); } catch { seen = null; }
    const changes = snapDiff(seen, snap);
    const lastLucky = Number(await getSetting(env, 'ig_pillar_luckydraw')) || 0, lastSite = Number(await getSetting(env, 'ig_pillar_site')) || 0;
    let pillar: Live['pillar'] = null;
    if (snap.draw?.on && snap.draw.closesAt > now && now - lastLucky > LUCKY_EVERY) pillar = 'luckydraw';
    else if (changes.length && now - lastSite > SITE_EVERY) pillar = 'site';
    return { text: siteText(snap, changes, now), pillar, snap, changes };
  } catch (e) { console.error('site live failed', String(e).slice(0, 120)); return null; }
}

/** Called when a reel brief about this pillar was handed to the pipeline. A "site" reel also marks the changes as told. */
export async function markPillarUsed(env: Env, live: Live, now = Date.now()): Promise<void> {
  if (live.pillar === 'luckydraw') await setSetting(env, 'ig_pillar_luckydraw', String(now));
  if (live.pillar === 'site') { await setSetting(env, 'ig_pillar_site', String(now)); await setSetting(env, 'ig_site_seen', JSON.stringify(live.snap)); }
  if (!(await getSetting(env, 'ig_site_seen'))) await setSetting(env, 'ig_site_seen', JSON.stringify(live.snap)); // first run: today is the starting point, not "news"
}
