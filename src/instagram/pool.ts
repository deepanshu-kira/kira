import type { Env } from '../types.ts';
import { audit, getSetting } from '../db.ts';
import { safeEqual } from '../security/auth.ts';
import { clip } from '../life/store.ts';
import { validMediaUrl } from './api.ts';
import { isRepeat } from './unique.ts';

// v5.18 The media inbox. Boss sends photos / reels to KIRA on Telegram (or adds an https link); the daily autopilot (daily.ts) posts them later.
// Only Boss's own Telegram chat can add to the pool (handleUpdate checks the chat id first), so nothing a stranger writes can ever be posted.
// A Telegram file never gets a public address of its own: Instagram fetches it through a signed, expiring KIRA link (/igm/...), and the bot token never leaves the Worker.

export type PoolKind = 'image' | 'video';
export interface PoolItem { id: number; kind: PoolKind; src: 'tg' | 'url'; ref: string; thumb: string; mime: string; size: number; note: string; status: string; post_id: number | null; created_at: number; used_at: number }
const COLS = 'id,kind,src,ref,thumb,mime,size,note,status,post_id,created_at,used_at';

export const TG_MAX_BYTES = 20_000_000; // Telegram lets a bot download files up to 20 MB
export const MAX_NEW = 200;
const LINK_DAYS = 3;

export interface Stock { image: number; video: number }
export async function poolStock(env: Env): Promise<Stock> {
  const { results } = await env.DB.prepare("SELECT kind, COUNT(*) AS n FROM ig_pool WHERE status='new' GROUP BY kind").all<{ kind: string; n: number }>();
  const m = Object.fromEntries(results.map((r) => [r.kind, Number(r.n)]));
  return { image: m.image ?? 0, video: m.video ?? 0 };
}
export async function listPool(env: Env, status = 'new', limit = 30): Promise<PoolItem[]> {
  return (await env.DB.prepare(`SELECT ${COLS} FROM ig_pool WHERE status=? ORDER BY CASE WHEN status='new' AND used_at>0 THEN used_at ELSE 0 END DESC, CASE WHEN used_at<0 THEN 1 ELSE 0 END, id LIMIT ?`).bind(status, Math.min(100, limit)).all<PoolItem>()).results;
}
export async function getPoolItem(env: Env, id: number): Promise<PoolItem | null> {
  return (await env.DB.prepare(`SELECT ${COLS} FROM ig_pool WHERE id=?`).bind(id).first<PoolItem>()) ?? null;
}

export interface NewItem { kind: PoolKind; src: 'tg' | 'url'; ref: string; uniq?: string; thumb?: string; mime?: string; size?: number; note?: string }
/** Returns the new id, or null when the same file is already in the pool. */
export async function addPool(env: Env, p: NewItem, now = Date.now()): Promise<number | null> {
  const waiting = Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM ig_pool WHERE status='new'").first<{ n: number }>())?.n ?? 0);
  if (waiting >= MAX_NEW) throw new Error(`Pool mein ${MAX_NEW} se zyada nahi ho sakte. Pehle kuch post hone do.`);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO ig_pool(kind,src,ref,thumb,uniq,mime,size,note,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .bind(p.kind, p.src, p.ref, p.thumb ?? '', p.uniq ?? '', p.mime ?? '', p.size ?? 0, cleanNote(p.note ?? ''), 'new', now).run();
  return (r.meta.changes ?? 0) === 1 ? Number(r.meta.last_row_id) : null;
}
export async function deletePool(env: Env, id: number): Promise<boolean> {
  return ((await env.DB.prepare("DELETE FROM ig_pool WHERE id=? AND status='new'").bind(id).run()).meta.changes ?? 0) === 1;
}
export const cleanNote = (s: string): string => clip(String(s).replace(/<[^>]*>/g, ' ').replace(/https?:\/\/\S+/gi, ' ').replace(/\s+/g, ' ').trim(), 300);

/** Notes of the videos already made: every status (waiting, posted, skipped) unless `postedOnly`. */
export async function videoNotes(env: Env, postedOnly = false, limit = 150): Promise<string[]> {
  return (await env.DB.prepare(`SELECT note FROM ig_pool WHERE kind='video' AND note<>''${postedOnly ? " AND status='used'" : ''} ORDER BY id DESC LIMIT ?`).bind(limit).all<{ note: string }>()).results.map((r) => r.note);
}

/**
 * The oldest waiting item of this kind is reserved for one post. Reserved items that never became a post are released by daily.ts.
 * A waiting reel that says the same thing as one already posted is skipped (not posted twice), unless Boss pinned it himself.
 */
export async function reserveNext(env: Env, kind: PoolKind, now = Date.now()): Promise<PoolItem | null> {
  let posted: string[] | null = null;
  for (let i = 0; i < 8; i++) {
    const row = await env.DB.prepare("SELECT id,note,used_at FROM ig_pool WHERE status='new' AND kind=? ORDER BY CASE WHEN used_at>0 THEN used_at ELSE 0 END DESC, CASE WHEN used_at<0 THEN 1 ELSE 0 END, id LIMIT 1").bind(kind).first<{ id: number; note: string; used_at: number }>();
    if (!row) return null;
    if (kind === 'video' && row.used_at <= 0) {
      posted ??= await videoNotes(env, true);
      if (isRepeat(row.note, posted)) {
        await env.DB.prepare("UPDATE ig_pool SET status='skipped' WHERE id=? AND status='new'").bind(row.id).run();
        await audit(env, 'instagram_daily', 'L2', 'duplicate skipped', `pool #${row.id}`);
        continue;
      }
    }
    const r = await env.DB.prepare("UPDATE ig_pool SET status='reserved', used_at=? WHERE id=? AND status='new'").bind(now, row.id).run();
    if ((r.meta.changes ?? 0) === 1) return getPoolItem(env, row.id);
  }
  return null;
}
/** Boss's "pehle ye": a waiting item moves to the front (the newest pin goes first). Only items that are still waiting can be pinned. */
export async function pinPool(env: Env, id: number, now = Date.now()): Promise<boolean> {
  return ((await env.DB.prepare("UPDATE ig_pool SET used_at=? WHERE id=? AND status='new'").bind(now, id).run()).meta.changes ?? 0) === 1;
}
export async function unpinPool(env: Env, id: number): Promise<boolean> {
  return ((await env.DB.prepare("UPDATE ig_pool SET used_at=0 WHERE id=? AND status='new'").bind(id).run()).meta.changes ?? 0) === 1;
}
/** Boss's own topic for one waiting item (the caption is written around it). Cleaned like every other pool note. */
export async function setPoolNote(env: Env, id: number, note: string): Promise<boolean> {
  return ((await env.DB.prepare("UPDATE ig_pool SET note=? WHERE id=? AND status='new'").bind(cleanNote(note), id).run()).meta.changes ?? 0) === 1;
}
/** A cancelled post gives its media back: the item is waiting again, at the FRONT of the line (Boss cancelled it, he can post it again). */
export async function returnToPool(env: Env, postId: number, now = Date.now(), front = true): Promise<number> {
  // front: next in line. Otherwise (used_at < 0) it waits behind every other item, so a "dusri media" redo really picks a different one.
  return Number(((await env.DB.prepare("UPDATE ig_pool SET status='new', post_id=NULL, used_at=? WHERE post_id=? AND status='used'").bind(front ? now : -now, postId).run()).meta.changes) ?? 0);
}
export async function releaseItem(env: Env, id: number, to: 'new' | 'skipped' = 'new'): Promise<void> {
  await env.DB.prepare("UPDATE ig_pool SET status=?, used_at=0 WHERE id=? AND status='reserved'").bind(to, id).run();
}
export async function markUsed(env: Env, id: number, postId: number, now = Date.now()): Promise<void> {
  await env.DB.prepare("UPDATE ig_pool SET status='used', post_id=?, used_at=? WHERE id=?").bind(postId, now, id).run();
}

// ---------------------------------------------------------------- Telegram -> pool

const wantsPool = (caption: string): boolean => /^\s*[#/]?ig\b/i.test(caption);
const stripTag = (caption: string): string => caption.replace(/^\s*[#/]?ig\b[:\-\s]*/i, '');

export async function inboxOn(env: Env, now = Date.now()): Promise<boolean> {
  return Number(await getSetting(env, 'ig_inbox_until')) > now;
}

function bestPhoto(sizes: any[]): { file_id: string; file_unique_id: string; file_size: number; width: number; height: number } | null {
  const ok = sizes.filter((p) => p?.file_id && (p.file_size ?? 0) <= TG_MAX_BYTES);
  return ok.length ? ok[ok.length - 1] : null; // Telegram lists sizes small to large
}

/**
 * A Telegram message from Boss. Returns the answer to send, or null when this message is not for the pool.
 * Videos always go to the pool (the bot has no other use for them). Photos need the caption to start with "ig" (or inbox mode on: /igin).
 */
export async function ingestTelegram(env: Env, msg: any, stockLine: (s: Stock) => Promise<string>): Promise<string | null> {
  const caption = String(msg?.caption ?? '');
  const doc = msg?.document;
  const docMime = String(doc?.mime_type ?? '').toLowerCase();
  const video = msg?.video ?? (doc && /^video\/(mp4|quicktime)$/.test(docMime) ? doc : null);
  const photo = Array.isArray(msg?.photo) && msg.photo.length ? msg.photo : null;
  const jpegDoc = doc && docMime === 'image/jpeg' ? doc : null;
  const otherImageDoc = doc && /^image\//.test(docMime) && !jpegDoc ? doc : null;
  if (!video && !photo && !jpegDoc && !otherImageDoc) return null;
  const forPool = !!video || wantsPool(caption) || (await inboxOn(env));
  if (!forPool) return null;
  const note = stripTag(caption);

  if (otherImageDoc) return 'Instagram par photo sirf JPEG chalti hai. Is photo ko file ki jagah normal "Photo" ke roop mein bhejo (caption mein "ig" likhna na bhoolna).';

  if (video) {
    if ((video.file_size ?? 0) > TG_MAX_BYTES) return 'Ye video 20 MB se badi hai, Telegram bot isse download nahi kar sakta. Chhota (compress) karke bhejo, ya kisi public https link ka use karo: /igpool add <https link> <note>.';
    const dur = Number(video.duration ?? 0);
    if (dur && (dur < 3 || dur > 900)) return 'Reel 3 second se 15 minute ke beech ki honi chahiye.';
    const id = await addPool(env, { kind: 'video', src: 'tg', ref: String(video.file_id), uniq: `tg:${video.file_unique_id ?? video.file_id}`, thumb: String(video.thumbnail?.file_id ?? video.thumb?.file_id ?? ''), mime: docMime || String(video.mime_type ?? 'video/mp4'), size: Number(video.file_size ?? 0), note });
    if (id === null) return 'Ye video pool mein pehle se hai.';
    const wide = Number(video.width) > Number(video.height) && Number(video.height) > 0;
    return `Reel pool mein jud gayi (#${id}).${wide ? '\nDhyan: ye video landscape hai. Reels ke liye 9:16 (khadi) video best rehti hai.' : ''}\n${await stockLine(await poolStock(env))}`;
  }

  const pick = photo ? bestPhoto(photo) : jpegDoc && (jpegDoc.file_size ?? 0) <= TG_MAX_BYTES ? { file_id: jpegDoc.file_id, file_unique_id: jpegDoc.file_unique_id, file_size: jpegDoc.file_size ?? 0, width: 0, height: 0 } : null;
  if (!pick) return 'Ye photo download nahi ho sakti (20 MB se badi hai). Chhoti photo bhejo.';
  if (pick.width && pick.height) {
    const ratio = pick.width / pick.height;
    if (ratio < 0.8 || ratio > 1.91) return 'Instagram photo ka shape 4:5 (khadi) se 1.91:1 (chauda) ke beech chahiye. Square ya 4:5 sabse achha chalta hai. Photo crop karke dobara bhejo.';
  }
  const id = await addPool(env, { kind: 'image', src: 'tg', ref: String(pick.file_id), uniq: `tg:${pick.file_unique_id ?? pick.file_id}`, mime: 'image/jpeg', size: pick.file_size, note });
  if (id === null) return 'Ye photo pool mein pehle se hai.';
  return `Photo pool mein jud gayi (#${id}).\n${await stockLine(await poolStock(env))}`;
}

/** Adds a public https link (a photo: .jpg/.jpeg, a reel: .mp4/.mov). Used by "/igpool add" and the dashboard. */
export async function addPoolUrl(env: Env, url: string, note = ''): Promise<{ id: number; kind: PoolKind }> {
  if (!validMediaUrl(url)) throw new Error('Link public https hona chahiye (jaise https://site.com/photo.jpg). IP ya local link nahi chalta.');
  const path = new URL(url).pathname;
  const kind: PoolKind | null = /\.(mp4|mov)$/i.test(path) ? 'video' : /\.jpe?g$/i.test(path) ? 'image' : null;
  if (!kind) throw new Error('Link .jpg/.jpeg (photo) ya .mp4/.mov (reel) par khatam hona chahiye. Instagram PNG photo nahi leta.');
  const id = await addPool(env, { kind, src: 'url', ref: url, uniq: `url:${url}`, note });
  if (id === null) throw new Error('Ye link pool mein pehle se hai.');
  return { id, kind };
}

// ---------------------------------------------------------------- signed public link for Telegram files

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
async function sig(secret: string, id: number, exp: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`igm.${id}.${exp}`)));
}
/** Reels made by the new pipeline open with a designed cover (marked in the mime). */
export const COVER_MIME = 'video/mp4; cover=first';
export const OLD_REEL_COVER_MS = 1500; // older reels start with an empty frame; 1.5 s in, the headline and character are on screen

/**
 * Which frame Instagram should use as the reel's cover, in ms. Instagram's default is the very first frame.
 * undefined = keep the default (a new reel with a built-in cover, or a link that is not from KIRA's pool).
 */
export async function reelThumbOffset(env: Env, url: string): Promise<number | undefined> {
  const base = String(env.PUBLIC_URL ?? '').replace(/\/$/, '') + '/igm/';
  if (!url.startsWith(base)) return undefined;
  const id = Number(/^(\d{1,9})\.(?:mp4|mov)\?/.exec(url.slice(base.length))?.[1] ?? 0);
  const it = id ? await getPoolItem(env, id) : null;
  return it && it.kind === 'video' && !it.mime.includes('cover=first') ? OLD_REEL_COVER_MS : undefined;
}

const extOf = (it: PoolItem): string => (it.kind === 'image' ? 'jpg' : /quicktime/i.test(it.mime) ? 'mov' : 'mp4');

/** The address Instagram downloads from. Telegram files go through KIRA (signed, 3 days); an https link is used as it is. */
export async function mediaUrl(env: Env, it: PoolItem, now = Date.now()): Promise<string> {
  if (it.src === 'url') return it.ref;
  if (!env.TOKEN_ENC_KEY) throw new Error('TOKEN_ENC_KEY secret chahiye (media link sign karne ke liye).');
  const exp = now + LINK_DAYS * 86_400_000;
  return `${env.PUBLIC_URL.replace(/\/$/, '')}/igm/${it.id}.${extOf(it)}?e=${exp}&s=${await sig(env.TOKEN_ENC_KEY, it.id, exp)}`;
}

/** GET /igm/<id>.<jpg|mp4|mov>?e=<expiry>&s=<signature>. Streams the Telegram file; the bot token is never in the answer. */
export async function serveMedia(env: Env, file: string, e: string, s: string, range: string | null, now = Date.now()): Promise<Response> {
  const m = /^(\d{1,9})\.(jpg|mp4|mov)$/.exec(file);
  const exp = Number(e);
  if (!m || !env.TOKEN_ENC_KEY || !Number.isFinite(exp) || exp < now || exp > now + (LINK_DAYS + 1) * 86_400_000 || !/^[0-9a-f]{64}$/.test(s)) return new Response('not found', { status: 404 });
  const id = Number(m[1]);
  if (!(await safeEqual(await sig(env.TOKEN_ENC_KEY, id, exp), s))) return new Response('not found', { status: 404 });
  const it = await getPoolItem(env, id);
  if (!it || it.src !== 'tg' || extOf(it) !== m[2]) return new Response('not found', { status: 404 });
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(it.ref)}`, { signal: AbortSignal.timeout(15_000) });
    const path = ((await r.json().catch(() => ({}))) as any)?.result?.file_path;
    if (!path || !/^[\w\-./]+$/.test(path)) return new Response('not found', { status: 404 });
    const up = await fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${path}`, { headers: range && /^bytes=\d*-\d*$/.test(range) ? { range } : {}, signal: AbortSignal.timeout(60_000) });
    if (!up.ok && up.status !== 206) return new Response('not found', { status: 404 });
    const h = new Headers({ 'content-type': it.kind === 'image' ? 'image/jpeg' : /quicktime/i.test(it.mime) ? 'video/quicktime' : 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
    for (const k of ['content-length', 'content-range']) { const v = up.headers.get(k); if (v) h.set(k, v); }
    return new Response(up.body, { status: up.status, headers: h });
  } catch { return new Response('unavailable', { status: 502 }); }
}

/** Downloads a pool photo (or a video's small preview picture) as base64 so a vision model can describe it. Max ~4 MB. Returns '' when it cannot. */
export async function fetchPreviewB64(env: Env, it: PoolItem): Promise<string> {
  const fileId = it.kind === 'image' ? (it.src === 'tg' ? it.ref : '') : it.thumb;
  if (!fileId) return '';
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`, { signal: AbortSignal.timeout(15_000) });
    const path = ((await r.json().catch(() => ({}))) as any)?.result?.file_path;
    if (!path) return '';
    const f = await fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${path}`, { signal: AbortSignal.timeout(20_000) });
    if (!f.ok) return '';
    const buf = new Uint8Array(await f.arrayBuffer());
    if (buf.length > 4_000_000) return '';
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(bin);
  } catch { return ''; }
}
