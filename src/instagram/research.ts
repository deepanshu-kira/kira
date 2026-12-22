import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';
import { fetchNews } from '../friday/rss.ts';
import { clip } from '../life/store.ts';
import { igMedia, type IgMedia } from './api.ts';

// Page + trend research for the reel writer: what worked on Boss's OWN page (likes and comments from the official API) and today's headlines about reels and small business marketing.
// Instagram's API gives no "trending" list, so trends come from public news headlines (and the YouTube Shorts references in refs.ts). All of it is DATA for tool-less calls. No AI call here.

const TTL = 12 * 3_600_000;
const NEWS = ['instagram reels trend India when:7d', 'small business marketing India when:7d'];
const score = (m: IgMedia): number => m.likes + 3 * m.comments;
const kindOf = (m: IgMedia): string => (m.product === 'REELS' || m.type === 'VIDEO' ? 'Reel' : 'Photo');
const line = (s: string): string => clip(s.split('\n')[0].replace(/https?:\/\/\S+|@[\w.]+/g, ' ').trim(), 90);

export function pageSummary(media: IgMedia[]): string {
  if (!media.length) return '';
  const avg = (k: string): string => { const x = media.filter((m) => kindOf(m) === k); return x.length ? `${k} average ${Math.round(x.reduce((a, m) => a + score(m), 0) / x.length)} (${x.length} posts)` : ''; };
  const ranked = [...media].filter((m) => m.caption).sort((a, b) => score(b) - score(a));
  const out = [`Our page, last ${media.length} posts (likes + 3x comments): ${[avg('Reel'), avg('Photo')].filter(Boolean).join(', ')}.`];
  const best = ranked.slice(0, 3).filter((m) => score(m) > 0);
  if (best.length) out.push('Did best:', ...best.map((m) => `- ${line(m.caption)}`));
  const weak = ranked.length > 5 ? ranked.slice(-2) : [];
  if (weak.length) out.push('Did worst:', ...weak.map((m) => `- ${line(m.caption)}`));
  return out.join('\n');
}

/** Cached for 12 hours. Never throws: with nothing to learn from, it is ''. */
export async function research(env: Env, now = Date.now()): Promise<string> {
  try {
    const hit = JSON.parse((await getSetting(env, 'ig_research')) || 'null') as { at: number; text: string } | null;
    if (hit && now - hit.at < TTL) return hit.text;
  } catch { /* a bad cached value is ignored */ }
  const [media, ...news] = await Promise.all([
    igMedia(env, 30).catch((): IgMedia[] => []),
    ...NEWS.map((q) => fetchNews(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`, 4).catch(() => [])),
  ]);
  const heads = news.flat().map((n) => clip(String(n.title ?? ''), 110)).filter(Boolean);
  const text = [pageSummary(media), heads.length ? `Headlines this week:\n${heads.map((h) => `- ${h}`).join('\n')}` : ''].filter(Boolean).join('\n').slice(0, 1600);
  if (text) await setSetting(env, 'ig_research', JSON.stringify({ at: now, text })).catch(() => undefined);
  return text;
}
