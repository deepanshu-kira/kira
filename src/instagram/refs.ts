import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';
import { clip } from '../life/store.ts';
import { nicheWinners, suggestKeywords } from '../google/ytx.ts';
import type { Pillar } from './brand.ts';

// v5.18 YouTube Shorts as a reference: what other creators' Shorts in this topic are doing right now (their public titles and tags).
// It only teaches the caption writer the hook style and the hashtags people use. Everything here is DATA written by strangers: it goes into a call that has no tools, is cut short, and links are removed.
// One search per pillar per day at most (the YouTube search bucket is 100 a day); if YouTube is not connected or the quota is used, the free search-box suggestions are used, and if even that fails the caption is written without references.

export interface Refs { titles: string[]; tags: string[]; ideas: string[]; source: 'youtube' | 'suggest' | 'none' }
const EMPTY: Refs = { titles: [], tags: [], ideas: [], source: 'none' };
const DAY = 86_400_000;

const clean = (s: unknown, n: number): string => clip(String(s ?? '').replace(/https?:\/\/\S+/gi, ' ').replace(/@\w+/g, ' '), n);

export async function shortsRefs(env: Env, p: Pillar, now = Date.now()): Promise<Refs> {
  const key = `igref_${p.id}`;
  try {
    const hit = JSON.parse((await getSetting(env, key)) || 'null') as { at: number; r: Refs } | null;
    if (hit && now - hit.at < DAY && hit.r?.source) return hit.r;
  } catch { /* a bad cached value is just ignored */ }

  let r: Refs = EMPTY;
  try {
    const w = (await nicheWinners(env, `${p.query} shorts`, 60, 12)).filter((v) => v.short || v.durationSec <= 70).slice(0, 5);
    if (w.length) {
      const tags = [...new Set(w.flatMap((v) => v.tags))].map((t) => clean(t, 30).replace(/\s+/g, '')).filter(Boolean).slice(0, 12);
      r = { titles: w.map((v) => clean(v.title, 90)).filter(Boolean), tags, ideas: [], source: 'youtube' };
    }
  } catch { /* not connected, quota used up or YouTube down: fall through to the free suggestions */ }
  if (r.source === 'none') {
    try {
      const s = (await suggestKeywords(p.query, 'hi')).map((x) => clean(x, 60)).filter(Boolean).slice(0, 10);
      if (s.length) r = { titles: [], tags: [], ideas: s, source: 'suggest' };
    } catch { /* no references today */ }
  }
  if (r.source !== 'none') await setSetting(env, key, JSON.stringify({ at: now, r })).catch(() => undefined);
  return r;
}

/** The references as a short DATA block for the caption prompt ('' when there are none). */
export function refsBlock(r: Refs): string {
  if (r.source === 'none') return '';
  const lines: string[] = [];
  if (r.titles.length) lines.push('Titles of Shorts that are doing well right now:', ...r.titles.map((t) => `- ${t}`));
  if (r.tags.length) lines.push(`Tags they use: ${r.tags.join(', ')}`);
  if (r.ideas.length) lines.push(`What people search for: ${r.ideas.join(' | ')}`);
  return lines.join('\n');
}
