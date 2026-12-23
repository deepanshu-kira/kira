import type { Env } from '../types.ts';
import { IgNotConnected, igCall } from './client.ts';

// Reads and writes on Boss's own Instagram professional account (official "Instagram API with Instagram Login", graph.instagram.com). Text that comes back (captions, comments, usernames) is DATA from other people.

export interface IgProfile { id: string; username: string; name: string; bio: string; followers: number; follows: number; posts: number; picture: string; website: string }
export interface IgMedia { id: string; caption: string; type: string; product: string; url: string; thumb: string; link: string; ts: number; likes: number; comments: number }
export interface IgComment { id: string; text: string; username: string; ts: number; likes: number; hidden: boolean; replied: boolean }

/** Instagram sends "2026-01-01T10:00:00+0000"; make it parseable everywhere. */
export const igTime = (s: unknown): number => { const t = Date.parse(String(s ?? '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2')); return Number.isFinite(t) ? t : 0; };
const num = (x: unknown): number => (Number.isFinite(Number(x)) ? Number(x) : 0);
const str = (x: unknown, max = 2200): string => String(x ?? '').slice(0, max);

const memo = new WeakMap<object, Map<string, { at: number; v: unknown }>>();
export async function igCached<T>(env: Env, key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  let m = memo.get(env.DB as object);
  if (!m) { m = new Map(); memo.set(env.DB as object, m); }
  const hit = m.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const v = await fn();
  m.set(key, { at: Date.now(), v });
  if (m.size > 30) { const first = m.keys().next().value; if (first !== undefined) m.delete(first); }
  return v;
}
export const igCacheClear = (env: Env): void => { memo.delete(env.DB as object); };

export async function igProfile(env: Env): Promise<IgProfile> {
  let d: any;
  try { d = await igCall(env, 'GET', '{me}', { fields: 'id,username,name,biography,followers_count,follows_count,media_count,profile_picture_url,website' }); }
  catch (e) { if (e instanceof IgNotConnected) throw e; d = await igCall(env, 'GET', '{me}', { fields: 'id,username,name,followers_count,follows_count,media_count,profile_picture_url' }); } // some accounts / API versions refuse biography or website
  return { id: str(d.id, 30), username: str(d.username, 40), name: str(d.name, 80), bio: str(d.biography, 300), followers: num(d.followers_count), follows: num(d.follows_count), posts: num(d.media_count), picture: str(d.profile_picture_url, 600), website: str(d.website, 200) };
}

export async function igMedia(env: Env, limit = 18): Promise<IgMedia[]> {
  const d = await igCall(env, 'GET', '{me}/media', { fields: 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count', limit: Math.min(50, Math.max(1, limit)) });
  return ((d.data ?? []) as any[]).map((m) => ({
    id: str(m.id, 40), caption: str(m.caption), type: str(m.media_type, 20), product: str(m.media_product_type, 20), url: str(m.media_url, 800), thumb: str(m.thumbnail_url, 800),
    link: str(m.permalink, 300), ts: igTime(m.timestamp), likes: num(m.like_count), comments: num(m.comments_count),
  }));
}

const MEDIA_METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions'];
const pick = (out: Record<string, number>, d: any) => { for (const m of d?.data ?? []) { const v = m?.values?.[0]?.value ?? m?.total_value?.value; if (typeof v === 'number') out[String(m.name)] = v; } };

/** Numbers for one post. Meta sometimes refuses one metric for a post type, so a failed combined call is retried metric by metric and missing ones are simply left out. */
export async function igMediaInsights(env: Env, mediaId: string): Promise<Record<string, number>> {
  if (!/^\d{5,25}$/.test(mediaId)) return {};
  const out: Record<string, number> = {};
  try { pick(out, await igCall(env, 'GET', `${mediaId}/insights`, { metric: MEDIA_METRICS.join(',') })); return out; } catch (e) { if (e instanceof IgNotConnected) throw e; }
  await Promise.all(MEDIA_METRICS.map(async (m) => { try { pick(out, await igCall(env, 'GET', `${mediaId}/insights`, { metric: m })); } catch (e) { if (e instanceof IgNotConnected) throw e; } }));
  return out;
}

const ACCOUNT_METRICS = ['reach', 'views', 'accounts_engaged', 'total_interactions'];
/** Account totals for the last N days (metrics Meta does not return, for example under 100 followers, are left out). */
export async function igAccountInsights(env: Env, days = 7): Promise<Record<string, number>> {
  const until = Math.floor(Date.now() / 1000), since = until - Math.min(30, Math.max(1, days)) * 86400;
  const out: Record<string, number> = {};
  await Promise.all(ACCOUNT_METRICS.map(async (m) => {
    try { const d = await igCall(env, 'GET', '{me}/insights', { metric: m, period: 'day', metric_type: 'total_value', since, until }); const v = d?.data?.[0]?.total_value?.value; if (typeof v === 'number') out[m] = v; }
    catch (e) { if (e instanceof IgNotConnected) throw e; }
  }));
  return out;
}

export async function igComments(env: Env, mediaId: string, own: string, limit = 30): Promise<IgComment[]> {
  if (!/^\d{5,25}$/.test(mediaId)) return [];
  const d = await igCall(env, 'GET', `${mediaId}/comments`, { fields: 'id,text,username,timestamp,like_count,hidden,replies.limit(8){id,username}', limit: Math.min(50, limit) });
  return ((d.data ?? []) as any[]).map((c) => ({
    id: str(c.id, 40), text: str(c.text, 1000), username: str(c.username, 40), ts: igTime(c.timestamp), likes: num(c.like_count), hidden: c.hidden === true,
    replied: !!own && ((c.replies?.data ?? []) as any[]).some((r) => String(r.username).toLowerCase() === own.toLowerCase()),
  }));
}

/** Every username that commented on a post (top-level comments), lowercased. Pages of 50, at most maxPages; complete=false means there were more. Used by the weekly lucky draw to match entries to real comments. */
export async function igCommenters(env: Env, mediaId: string, maxPages = 25): Promise<{ users: string[]; complete: boolean }> {
  if (!/^\d{5,25}$/.test(mediaId)) return { users: [], complete: true };
  const users = new Set<string>();
  let after = '';
  for (let page = 0; page < maxPages; page++) {
    const d = await igCall(env, 'GET', `${mediaId}/comments`, { fields: 'username,timestamp', limit: 50, ...(after ? { after } : {}) });
    for (const c of (d.data ?? []) as any[]) if (c?.username) users.add(str(c.username, 40).toLowerCase());
    after = str(d?.paging?.cursors?.after, 300);
    if (!d?.paging?.next || !after) return { users: [...users], complete: true };
  }
  return { users: [...users], complete: false };
}

const CID = /^\d{5,25}(_\d{5,25})?$/;
export const isCommentId = (s: unknown): s is string => typeof s === 'string' && CID.test(s);
export async function igReply(env: Env, commentId: string, text: string): Promise<string> {
  if (!isCommentId(commentId)) throw new Error('bad comment id');
  const d = await igCall(env, 'POST', `${commentId}/replies`, { message: text.slice(0, 2200) });
  return str(d.id, 40);
}
export async function igHide(env: Env, commentId: string, hide: boolean): Promise<void> {
  if (!isCommentId(commentId)) throw new Error('bad comment id');
  await igCall(env, 'POST', commentId, { hide });
}
export async function igDeleteComment(env: Env, commentId: string): Promise<void> {
  if (!isCommentId(commentId)) throw new Error('bad comment id');
  await igCall(env, 'DELETE', commentId);
}

// ---------------------------------------------------------------- publishing

export type PostKind = 'image' | 'reel' | 'story' | 'carousel';
export const POST_KINDS: PostKind[] = ['image', 'reel', 'story', 'carousel'];
const isVideo = (u: string) => /\.(mp4|mov)(\?|#|$)/i.test(u);

/** Instagram downloads the file itself, so it must be a public https link to a real host (no IPs, no local names). */
export function validMediaUrl(u: unknown): u is string {
  if (typeof u !== 'string' || u.length > 1000) return false;
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:' || x.username || x.password) return false;
    const h = x.hostname.toLowerCase();
    if (!h.includes('.') || /^\d+(\.\d+){3}$/.test(h) || h.startsWith('[') || h.endsWith('.local') || h.endsWith('.internal') || h === 'localhost') return false;
    return true;
  } catch { return false; }
}

/** null when the caption is fine, else the problem in plain words. */
export function captionProblem(caption: string): string | null {
  if (caption.length > 2200) return 'Caption 2200 akshar se chhota rakho.';
  if ((caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length > 30) return 'Instagram sirf 30 hashtags allow karta hai.';
  if ((caption.match(/@[\w.]+/g) ?? []).length > 20) return 'Ek caption mein 20 se zyada @mention nahi ho sakte.';
  return null;
}

export function postProblem(kind: string, urls: string[], caption: string): string | null {
  if (!POST_KINDS.includes(kind as PostKind)) return 'Post ka type image, reel, story ya carousel hona chahiye.';
  if (!urls.length) return 'Media ka link chahiye.';
  if (urls.some((u) => !validMediaUrl(u))) return 'Media link public https hona chahiye (jaise https://site.com/photo.jpg). IP ya local link nahi chalta.';
  if (kind === 'carousel' ? urls.length < 2 || urls.length > 10 : urls.length !== 1) return kind === 'carousel' ? 'Carousel mein 2 se 10 links chahiye.' : 'Is type mein sirf 1 link do.';
  if (kind === 'reel' && !isVideo(urls[0])) return 'Reel ke liye video link (.mp4 ya .mov) chahiye.';
  if (kind === 'image' && isVideo(urls[0])) return 'Ye video link hai. Reel chuno.';
  return captionProblem(caption);
}

/** Step 1 of publishing: Instagram fetches the media and prepares a "container". Returns its id. Nothing is public yet. */
export async function createContainer(env: Env, kind: PostKind, urls: string[], caption: string, shareToFeed = true, thumbOffset?: number): Promise<string> {
  const media = (u: string) => (isVideo(u) ? { video_url: u } : { image_url: u });
  if (kind === 'image') return String((await igCall(env, 'POST', '{me}/media', { image_url: urls[0], caption })).id);
  if (kind === 'reel') return String((await igCall(env, 'POST', '{me}/media', { media_type: 'REELS', video_url: urls[0], caption, share_to_feed: shareToFeed, ...(thumbOffset ? { thumb_offset: thumbOffset } : {}) })).id);
  if (kind === 'story') return String((await igCall(env, 'POST', '{me}/media', { media_type: 'STORIES', ...media(urls[0]) })).id);
  const kids: string[] = [];
  for (const u of urls) kids.push(String((await igCall(env, 'POST', '{me}/media', { is_carousel_item: true, ...(isVideo(u) ? { media_type: 'VIDEO', video_url: u } : { image_url: u }) })).id));
  return String((await igCall(env, 'POST', '{me}/media', { media_type: 'CAROUSEL', children: kids.join(','), caption })).id);
}

export async function containerStatus(env: Env, id: string): Promise<{ code: string; detail: string }> {
  const d = await igCall(env, 'GET', id, { fields: 'status_code,status' });
  return { code: str(d.status_code, 20), detail: str(d.status, 200) };
}
/** Step 2: makes the prepared post live. */
export async function publishContainer(env: Env, id: string): Promise<string> { return str((await igCall(env, 'POST', '{me}/media_publish', { creation_id: id })).id, 40); }
export async function mediaPermalink(env: Env, id: string): Promise<string> { try { return str((await igCall(env, 'GET', id, { fields: 'permalink' })).permalink, 300); } catch (e) { if (e instanceof IgNotConnected) throw e; return ''; } }