import type { Env } from '../types.ts';
import { audit } from '../db.ts';
import { proactive } from '../friday/notify.ts';
import { IgError, IgNotConnected } from './client.ts';
import { reelThumbOffset, returnToPool } from './pool.ts';
import { containerStatus, createContainer, mediaPermalink, postProblem, publishContainer, type PostKind } from './api.ts';

// Posting to Instagram in two steps (create a container, then publish it). A queued row moves queued -> creating -> processing -> publishing -> published.
// Every state change is claimed with UPDATE ... WHERE status=<old> first, so two overlapping runs can never create or publish the same post twice.
// A publish call is NEVER retried after it started: if it fails in an unclear way the row is marked failed and Boss checks Instagram himself.

export interface IgPost {
  id: number; kind: PostKind; urls: string[]; caption: string; share_to_feed: number; run_at: number; status: string;
  container: string | null; media_id: string | null; permalink: string | null; error: string | null; tries: number; created_at: number; updated_at: number;
}
const COLS = 'id,kind,urls,caption,share_to_feed,run_at,status,container,media_id,permalink,error,tries,created_at,updated_at';
const parse = (r: any): IgPost => ({ ...r, urls: (() => { try { const u = JSON.parse(r.urls); return Array.isArray(u) ? u.map(String) : []; } catch { return []; } })() });

export const DAILY_POST_CAP = 25; // Instagram allows 100 API posts per 24 hours; KIRA stays far below that
const HOUR = 3_600_000;
const MAX_TRIES = 3;
const PROCESS_TIMEOUT = 40 * 60_000; // a video that is still not ready after this long is given up
const STUCK = 10 * 60_000;

export async function queuePost(env: Env, p: { kind: string; urls: string[]; caption: string; shareToFeed?: boolean; runAt?: number }, now = Date.now()): Promise<number> {
  const caption = p.caption.trim();
  const bad = postProblem(p.kind, p.urls, caption);
  if (bad) throw new IgError(bad, 400);
  const runAt = p.runAt && p.runAt > now ? p.runAt : now;
  if (runAt > now + 60 * 86_400_000) throw new IgError('Itni door ka schedule nahi (60 din tak).', 400);
  const r = await env.DB.prepare('INSERT INTO ig_posts(kind,urls,caption,share_to_feed,run_at,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
    .bind(p.kind, JSON.stringify(p.urls), caption, p.shareToFeed === false ? 0 : 1, runAt, 'queued', now, now).run();
  return Number(r.meta.last_row_id);
}

export async function getPost(env: Env, id: number): Promise<IgPost | null> {
  const r = await env.DB.prepare(`SELECT ${COLS} FROM ig_posts WHERE id=?`).bind(id).first();
  return r ? parse(r) : null;
}
export async function listPosts(env: Env, limit = 15): Promise<IgPost[]> {
  const { results } = await env.DB.prepare(`SELECT ${COLS} FROM ig_posts ORDER BY CASE WHEN status IN ('queued','creating','processing','publishing') THEN 0 ELSE 1 END, run_at DESC, id DESC LIMIT ?`).bind(Math.min(50, limit)).all();
  return results.map(parse);
}
/**
 * Only a post that has not started yet can be cancelled. The media it used goes back to the front of the pool (Boss cancelled, nothing was posted).
 * `redo` also frees the daily slot, so the autopilot prepares that slot again (with the next media) while it is still in time; otherwise the slot is marked cancelled.
 */
export async function cancelPost(env: Env, id: number, now = Date.now(), redo = false): Promise<boolean> {
  const r = await env.DB.prepare("UPDATE ig_posts SET status='cancelled', updated_at=? WHERE id=? AND status='queued'").bind(now, id).run();
  if ((r.meta.changes ?? 0) !== 1) return false;
  await returnToPool(env, id, now, !redo).catch(() => 0);
  if (redo) await env.DB.prepare("DELETE FROM ig_daily WHERE post_id=? AND status='queued'").bind(id).run().catch(() => undefined);
  else await env.DB.prepare("UPDATE ig_daily SET status='cancelled', note='Boss ne cancel ki' WHERE post_id=? AND status='queued'").bind(id).run().catch(() => undefined);
  return true;
}

/** Change the caption and/or time of a post that has not started yet. The same checks as a new post run again. Returns false when it is no longer queued. */
export async function editQueued(env: Env, id: number, p: { caption?: string; runAt?: number }, now = Date.now()): Promise<boolean> {
  const cur = await getPost(env, id);
  if (!cur || cur.status !== 'queued') return false;
  const caption = p.caption === undefined ? cur.caption : p.caption.trim();
  const bad = postProblem(cur.kind, cur.urls, caption);
  if (bad) throw new IgError(bad, 400);
  const runAt = p.runAt === undefined ? cur.run_at : Math.max(now, p.runAt);
  if (runAt > now + 60 * 86_400_000) throw new IgError('Itni door ka schedule nahi (60 din tak).', 400);
  const r = await env.DB.prepare("UPDATE ig_posts SET caption=?, run_at=?, updated_at=? WHERE id=? AND status='queued'").bind(caption, runAt, now, id).run();
  return (r.meta.changes ?? 0) === 1;
}

/** A failed post can be tried again ONLY when nothing could have been published: a failure while publishing ("check Instagram") is never retried (it could post twice). */
export const retryable = (p: Pick<IgPost, 'status' | 'error' | 'media_id'>): boolean =>
  p.status === 'failed' && !p.media_id && !/^(Publish ke waqt|Pata nahi chala)/.test(p.error ?? '');
export async function retryPost(env: Env, id: number, now = Date.now()): Promise<boolean> {
  const p = await getPost(env, id);
  if (!p || !retryable(p)) return false;
  const r = await env.DB.prepare("UPDATE ig_posts SET status='queued', error=NULL, tries=0, container=NULL, run_at=?, updated_at=? WHERE id=? AND status='failed'").bind(now, now, id).run();
  return (r.meta.changes ?? 0) === 1;
}

async function publishedLast24h(env: Env, now: number): Promise<number> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM ig_posts WHERE status IN ('published','publishing') AND updated_at>=?").bind(now - 24 * HOUR).first<{ n: number }>();
  return Number(r?.n ?? 0);
}

const set = (env: Env, id: number, from: string, to: string, fields: Record<string, unknown>, now: number) => {
  const keys = Object.keys(fields);
  return env.DB.prepare(`UPDATE ig_posts SET status=?, updated_at=?${keys.map((k) => `, ${k}=?`).join('')} WHERE id=? AND status=?`).bind(to, now, ...keys.map((k) => fields[k]), id, from).run();
};

export type Step = 'published' | 'processing' | 'failed' | 'queued' | 'skipped';

/** Moves one post one step forward. Safe to call again and again (every 5 minutes, or right after "Post now"). */
export async function advancePost(env: Env, post: IgPost, now = Date.now()): Promise<Step> {
  if (post.status === 'queued' || (post.status === 'creating' && now - post.updated_at > STUCK)) {
    if (post.status === 'queued' && post.run_at > now) return 'skipped';
    if (post.kind !== 'story' && (await publishedLast24h(env, now)) >= DAILY_POST_CAP) { await set(env, post.id, post.status, 'queued', { run_at: now + HOUR }, now); return 'skipped'; }
    if ((await set(env, post.id, post.status, 'creating', {}, now)).meta.changes !== 1) return 'skipped';
    try {
      const cover = post.kind === 'reel' ? await reelThumbOffset(env, post.urls[0]) : undefined;
      const container = await createContainer(env, post.kind, post.urls, post.caption, post.share_to_feed === 1, cover);
      await set(env, post.id, 'creating', 'processing', { container }, now);
      return 'processing';
    } catch (e) {
      if (e instanceof IgNotConnected) { await set(env, post.id, 'creating', 'queued', { run_at: now + 30 * 60_000 }, now); return 'queued'; }
      const tries = post.tries + 1, msg = String((e as Error).message ?? e).slice(0, 300);
      if (tries >= MAX_TRIES) { await set(env, post.id, 'creating', 'failed', { error: msg, tries }, now); return failed(env, post, msg); }
      await set(env, post.id, 'creating', 'queued', { error: msg, tries, run_at: now + 10 * 60_000 }, now);
      return 'queued';
    }
  }

  if (post.status === 'processing' && post.container) {
    let st: { code: string; detail: string };
    try { st = await containerStatus(env, post.container); } catch (e) { if (e instanceof IgNotConnected) return 'processing'; return now - post.updated_at > PROCESS_TIMEOUT ? giveUp(env, post, String((e as Error).message).slice(0, 200), now) : 'processing'; }
    if (st.code === 'ERROR' || st.code === 'EXPIRED') { const msg = `Instagram ne media accept nahi kiya (${st.code}${st.detail ? ': ' + st.detail : ''}). Link/format check karo.`; await set(env, post.id, 'processing', 'failed', { error: msg }, now); return failed(env, post, msg); }
    if (st.code !== 'FINISHED' && st.code !== 'PUBLISHED') return now - post.created_at > PROCESS_TIMEOUT ? giveUp(env, post, 'Instagram media tayyar nahi kar paya (bahut der lag gayi).', now) : 'processing';
    if ((await set(env, post.id, 'processing', 'publishing', {}, now)).meta.changes !== 1) return 'skipped';
    try {
      const mediaId = await publishContainer(env, post.container);
      const permalink = await mediaPermalink(env, mediaId);
      await set(env, post.id, 'publishing', 'published', { media_id: mediaId, permalink, error: null }, now);
      await audit(env, 'instagram_publish', 'L2', 'ok', `${post.kind} #${post.id}`);
      await proactive(env, 'instagram', `Instagram par post live ho gayi, Boss (${post.kind}).${permalink ? '\n' + permalink : ''}`, 'normal').catch(() => undefined);
      return 'published';
    } catch (e) {
      if (e instanceof IgNotConnected) { await set(env, post.id, 'publishing', 'processing', {}, now); return 'processing'; }
      if (e instanceof IgError && (e.code === 9007 || e.sub === 2207027)) { await set(env, post.id, 'publishing', 'processing', {}, now); return 'processing'; } // media not ready yet: safe to try later
      const msg = `Publish ke waqt error aaya, Instagram app mein check karo ki post gayi ya nahi: ${String((e as Error).message ?? e).slice(0, 200)}`;
      await set(env, post.id, 'publishing', 'failed', { error: msg }, now);
      return failed(env, post, msg);
    }
  }
  return 'skipped';
}

async function giveUp(env: Env, post: IgPost, msg: string, now: number): Promise<Step> {
  await set(env, post.id, 'processing', 'failed', { error: msg }, now);
  return failed(env, post, msg);
}
async function failed(env: Env, post: IgPost, msg: string): Promise<Step> {
  await audit(env, 'instagram_publish', 'L2', 'failed', `#${post.id} ${msg}`.slice(0, 200));
  await proactive(env, 'instagram', `Instagram post #${post.id} (${post.kind}) nahi ja payi: ${msg}`, 'normal').catch(() => undefined);
  return 'failed';
}

/** What the 5-minute cron works on: due posts, posts being prepared, and rows stuck half-way. */
export async function duePosts(env: Env, now = Date.now()): Promise<IgPost[]> {
  const { results } = await env.DB.prepare(`SELECT ${COLS} FROM ig_posts WHERE (status='queued' AND run_at<=?) OR status='processing' OR (status='creating' AND updated_at<?) ORDER BY run_at LIMIT 3`).bind(now, now - STUCK).all();
  return results.map(parse);
}

/** A publish that started but never reported back: do not guess, tell Boss to look. */
export async function markStuckPublishing(env: Env, now = Date.now()): Promise<number> {
  const r = await env.DB.prepare("UPDATE ig_posts SET status='failed', error=?, updated_at=? WHERE status='publishing' AND updated_at<?")
    .bind('Pata nahi chala post gayi ya nahi. Instagram app mein check karo.', now, now - 15 * 60_000).run();
  return r.meta.changes ?? 0;
}

/** "Post now" from the dashboard: queue it, then give Instagram a few seconds to prepare it (images are usually instant). Videos may finish on a later cron tick. */
export async function postNow(env: Env, id: number, waitMs = 20_000): Promise<IgPost | null> {
  const end = Date.now() + waitMs;
  for (;;) {
    const p = await getPost(env, id);
    if (!p) return null;
    if (!['queued', 'processing', 'creating'].includes(p.status)) return p;
    await advancePost(env, p);
    const q = await getPost(env, id);
    if (!q || !['queued', 'processing', 'creating'].includes(q.status) || Date.now() + 4_000 > end) return q;
    await new Promise((r) => setTimeout(r, 4_000));
  }
}