import type { Env } from '../types.ts';
import { istDateKey } from '../lib/time.ts';
import { getSetting, setSetting } from '../db.ts';
import { markIdeaUsed } from './ideas.ts';
import { TRENDING_THEME } from './plan.ts';

// v5.16 Shorts: history of the Shorts the GitHub pipeline made (it posts each one to /ingest/short).
export interface ShortRow { id: number; ist_day: string; theme: string; topic: string; title: string; video_id: string; privacy: string; dry_run: number; ts: number }
const KEEP = 200;
const t = (v: unknown, max: number) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

/** Saves one Short. A second record for the same day + video id is ignored (the workflow can retry). Returns null for junk. */
export async function recordShort(env: Env, raw: any, now = Date.now()): Promise<ShortRow | null> {
  if (!raw || typeof raw !== 'object') return null;
  const day = t(raw.ist_day, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !t(raw.title, 200)) return null;
  const videoId = /^[\w-]{6,20}$/.test(t(raw.video_id, 20)) ? t(raw.video_id, 20) : '';
  const dup = videoId ? await env.DB.prepare('SELECT id FROM shorts WHERE ist_day=? AND video_id=?').bind(day, videoId).first<{ id: number }>() : null;
  if (dup) return env.DB.prepare('SELECT * FROM shorts WHERE id=?').bind(dup.id).first<ShortRow>();
  const r = await env.DB.prepare('INSERT INTO shorts(ist_day,theme,topic,title,video_id,privacy,dry_run,ts) VALUES(?,?,?,?,?,?,?,?)')
    .bind(day, t(raw.theme, 80), t(raw.topic, 200), t(raw.title, 200), videoId, t(raw.privacy, 12), raw.dry_run ? 1 : 0, now).run();
  await env.DB.prepare('DELETE FROM shorts WHERE id <= (SELECT MAX(id) - ? FROM shorts)').bind(KEEP).run();
  const ideaId = Number(raw.idea_id);
  if (!raw.dry_run && Number.isInteger(ideaId) && ideaId > 0) await markIdeaUsed(env, ideaId, day); // a dry run leaves the idea queued
  return env.DB.prepare('SELECT * FROM shorts WHERE id=?').bind(Number(r.meta.last_row_id)).first<ShortRow>();
}

export async function listShorts(env: Env, limit = 14): Promise<ShortRow[]> {
  const { results } = await env.DB.prepare('SELECT * FROM shorts ORDER BY id DESC LIMIT ?').bind(Math.max(1, Math.min(60, limit))).all<ShortRow>();
  return results;
}

/** Today's real (not dry-run) Short, if it was made. Extra trending Shorts do not count. */
export async function todaysShort(env: Env, now = Date.now()): Promise<ShortRow | null> {
  return env.DB.prepare('SELECT * FROM shorts WHERE ist_day=? AND dry_run=0 AND theme<>? ORDER BY id DESC LIMIT 1').bind(istDateKey(new Date(now)), TRENDING_THEME).first<ShortRow>();
}

/** Days in a row (ending today or yesterday) that have a real Short. */
export function streak(days: string[], today: string): number {
  const have = new Set(days);
  let n = 0, d = new Date(`${today}T12:00:00Z`);
  if (!have.has(today)) d = new Date(d.getTime() - 86_400_000); // today may simply not be done yet
  while (have.has(d.toISOString().slice(0, 10))) { n++; d = new Date(d.getTime() - 86_400_000); }
  return n;
}

// v5.17 Shorts made in advance: the pipeline tells KIRA which finished Shorts are waiting for their upload (the files stay on GitHub).
export interface QueuedShort { day: string; theme: string; title: string; topic: string; seconds: number; quality: number | null; part: number | null; parts_total: number | null }
const QUEUE_KEY = 'shorts_queue';
const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);

/** Replaces the saved queue (the pipeline always sends the whole list). Junk entries are dropped; at most 10 are kept. */
export async function saveQueue(env: Env, raw: unknown): Promise<QueuedShort[]> {
  const list = Array.isArray(raw) ? raw : [];
  const items: QueuedShort[] = [];
  for (const r of list.slice(0, 10)) {
    if (!r || typeof r !== 'object') continue;
    const day = t((r as any).day, 10);
    const title = t((r as any).title, 200);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !title) continue;
    items.push({ day, theme: t((r as any).theme, 80), title, topic: t((r as any).topic, 200), seconds: num((r as any).seconds, 0, 600) ?? 0, quality: num((r as any).quality, 0, 10), part: num((r as any).part, 1, 9), parts_total: num((r as any).parts_total, 1, 9) });
  }
  await setSetting(env, QUEUE_KEY, JSON.stringify(items));
  return items;
}

export async function getQueue(env: Env): Promise<QueuedShort[]> {
  try {
    const v = JSON.parse((await getSetting(env, QUEUE_KEY)) ?? '[]');
    if (!Array.isArray(v) || !v.length) return [];
    // jo Short upload ho chuka hai wo queue mein dobara kabhi nahi dikhta
    const { results } = await env.DB.prepare('SELECT title FROM shorts WHERE dry_run=0').all<{ title: string }>();
    const done = new Set(results.map((r) => r.title));
    return (v as QueuedShort[]).filter((q) => !done.has(q.title)).slice(0, 10);
  } catch { return []; }
}
