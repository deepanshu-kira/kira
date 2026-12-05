import type { Env } from '../types.ts';
import { gcached, gget, gput, gresumable } from './client.ts';
import { addUsage, getUsage, getSetting, setSetting } from '../db.ts';
import { redact } from '../security/filter.ts';

const DAILY_UNIT_CAP = 9000; // Google default is 10,000 units/day
const B = 'https://www.googleapis.com/youtube/v3';

const MEMO_MS = 60_000;

/** Channel + the newest N uploads (id, snippet, statistics). v5.6: once the uploads playlist id is saved, the channel and the playlist are asked at the same time (one round trip less). */
async function channelAndLatest(env: Env, n: number): Promise<{ c: any; videos: any[] } | null> {
  const guess = (await getSetting(env, 'yt_uploads_pl')) ?? '';
  const chReq = gget(env, `${B}/channels?part=snippet,statistics,contentDetails&mine=true`);
  const plUrl = (id: string) => `${B}/playlistItems?part=contentDetails&maxResults=${n}&playlistId=${encodeURIComponent(id)}`;
  const guessReq = guess ? gget(env, plUrl(guess)).catch(() => null) : null;
  const ch = await chReq;
  await addUsage(env, 'yt_units', 1);
  const c = ch.items?.[0];
  if (!c) { void guessReq; return null; }
  const real = String(c.contentDetails?.relatedPlaylists?.uploads ?? guess);
  if (c.id) await setSetting(env, 'yt_channel_id', String(c.id)).catch(() => undefined);
  if (real && real !== guess) await setSetting(env, 'yt_uploads_pl', real).catch(() => undefined);
  const plRes = real ? (guessReq && real === guess ? await guessReq : null) ?? await gget(env, plUrl(real)) : null;
  if (plRes) await addUsage(env, 'yt_units', 1);
  const ids = (plRes?.items ?? []).map((i: any) => i.contentDetails?.videoId).filter(Boolean).join(',');
  if (!ids) return { c, videos: [] };
  const v = await gget(env, `${B}/videos?part=snippet,statistics&id=${ids}`);
  await addUsage(env, 'yt_units', 1);
  return { c, videos: v.items ?? [] };
}

/** Channel stats + last 5 uploads. Costs about 3 quota units (none when the same answer was given in the last minute). */
export async function channelSummary(env: Env): Promise<string> {
  if ((await getUsage(env, 'yt_units')) > DAILY_UNIT_CAP) return 'Aaj ka YouTube quota lagbhag khatam hai, kal try karte hain.';
  return gcached(env, 'summary', MEMO_MS, async () => {
    const r = await channelAndLatest(env, 5);
    if (!r) return 'Is Google account par koi YouTube channel nahi mila.';
    const s = r.c.statistics ?? {};
    let out = `Channel: ${r.c.snippet?.title}\nSubscribers: ${s.hiddenSubscriberCount ? 'hidden' : s.subscriberCount}\nTotal views: ${s.viewCount}\nVideos: ${s.videoCount}`;
    if (r.videos.length) out += '\nLatest videos:\n' + r.videos.map((x: any) =>
      `- ${x.snippet?.title} | views ${x.statistics?.viewCount ?? '?'} | likes ${x.statistics?.likeCount ?? '?'} | comments ${x.statistics?.commentCount ?? '?'}`).join('\n');
    return out;
  });
}

const oneLine = (t: unknown, n: number) => redact(String(t ?? '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, n);
const overCap = async (env: Env) => (await getUsage(env, 'yt_units')) > DAILY_UNIT_CAP;

/** One-paragraph channel snapshot for briefs (3 requests, ~3 quota units). Also remembers the channel id. */
export async function channelBrief(env: Env): Promise<string> {
  if (await overCap(env)) return 'YouTube quota aaj lagbhag khatam hai.';
  const ch = await gget(env, `${B}/channels?part=statistics,contentDetails&mine=true`);
  await addUsage(env, 'yt_units', 1);
  const c = ch.items?.[0];
  if (!c) return 'Is Google account par YouTube channel nahi mila.';
  await setSetting(env, 'yt_channel_id', String(c.id));
  const s = c.statistics ?? {};
  let out = `Subscribers ${s.hiddenSubscriberCount ? 'hidden' : s.subscriberCount ?? '?'} | views ${s.viewCount ?? '?'} | videos ${s.videoCount ?? '?'}`;
  const uploads = c.contentDetails?.relatedPlaylists?.uploads;
  if (uploads) {
    const pl = await gget(env, `${B}/playlistItems?part=contentDetails&maxResults=1&playlistId=${encodeURIComponent(uploads)}`);
    await addUsage(env, 'yt_units', 1);
    const id = pl.items?.[0]?.contentDetails?.videoId;
    if (id) {
      const v = await gget(env, `${B}/videos?part=snippet,statistics&id=${encodeURIComponent(id)}`);
      await addUsage(env, 'yt_units', 1);
      const x = v.items?.[0];
      if (x) out += `\nLatest: ${oneLine(x.snippet?.title, 80)} | views ${x.statistics?.viewCount ?? '?'} | likes ${x.statistics?.likeCount ?? '?'} | comments ${x.statistics?.commentCount ?? '?'}`;
    }
  }
  return out;
}

export interface CommentItem { id: string; author: string; text: string; likes: number; videoId: string; at: number }

/** Newest comments on the channel's videos (2 quota units at most). Comment text is untrusted data: cleaned, never obeyed. */
export async function recentComments(env: Env, sinceMs: number, max = 20): Promise<CommentItem[]> {
  if (await overCap(env)) return [];
  let channelId = await getSetting(env, 'yt_channel_id');
  if (!channelId) {
    const ch = await gget(env, `${B}/channels?part=id&mine=true`);
    await addUsage(env, 'yt_units', 1);
    channelId = ch.items?.[0]?.id ?? '';
    if (!channelId) return [];
    await setSetting(env, 'yt_channel_id', channelId);
  }
  const data = await gget(env, `${B}/commentThreads?part=snippet&allThreadsRelatedToChannelId=${encodeURIComponent(channelId)}&order=time&maxResults=${max}`);
  await addUsage(env, 'yt_units', 1);
  const out: CommentItem[] = [];
  for (const t of data.items ?? []) {
    const sn = t.snippet?.topLevelComment?.snippet;
    const at = Date.parse(sn?.publishedAt ?? '');
    if (!sn || !Number.isFinite(at) || at < sinceMs) continue;
    out.push({ id: String(t.snippet?.topLevelComment?.id ?? '').slice(0, 80), author: oneLine(sn.authorDisplayName, 30), text: oneLine(sn.textOriginal ?? sn.textDisplay, 110), likes: Number(sn.likeCount) || 0, videoId: String(t.snippet?.videoId ?? '').slice(0, 20), at });
  }
  return out;
}

// ---------------------------------------------------------------- upload + edit helpers (Phase 12)

export interface VideoMeta { title: string; description: string; tags: string[]; short: boolean }

/** What YouTube accepts: title max 100 chars without < >, description max 5000 bytes, all tags together max 500 chars. */
export function cleanMeta(a: { title?: unknown; description?: unknown; tags?: unknown; kind?: unknown }): VideoMeta {
  const noAngle = (t: string) => t.replace(/[<>]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
  const short = String(a.kind ?? '').toLowerCase() === 'short';
  let title = noAngle(String(a.title ?? '')).replace(/\s+/g, ' ').trim();
  let description = noAngle(String(a.description ?? '')).trim();
  const raw = Array.isArray(a.tags) ? a.tags.map(String) : String(a.tags ?? '').split(/[,\n]/);
  const seen = new Set<string>();
  const tags: string[] = [];
  let used = 0;
  for (const r of raw) {
    const t = noAngle(r).replace(/^#/, '').replace(/\s+/g, ' ').replace(/,/g, '').trim().slice(0, 30);
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    const cost = t.length + (t.includes(' ') ? 2 : 0) + 1; // quotes around multi-word tags + comma
    if (used + cost > 480) break;
    seen.add(k); tags.push(t); used += cost;
  }
  if (short) { // YouTube calls a vertical video of 3 minutes or less a Short; #Shorts makes it explicit
    if (!/#shorts\b/i.test(title + ' ' + description)) {
      if (title.length + 8 <= 100 && !description) title = `${title} #Shorts`;
      else description = `${description}${description ? '\n\n' : ''}#Shorts`;
    }
  }
  title = title.slice(0, 100).trim();
  while (new TextEncoder().encode(description).length > 4900) description = description.slice(0, -100);
  return { title, description, tags, short };
}

/** Quota: a video upload costs 1,600 units, so only about 5 fit a day. Returns an error sentence or ''. */
export async function uploadQuotaError(env: Env): Promise<string> {
  return (await getUsage(env, 'yt_units')) + 1600 > 9500 ? 'Aaj ka YouTube quota upload ke liye kaafi nahi bacha (ek upload 1600 units leta hai). Kal try karte hain.' : '';
}

export async function startUpload(env: Env, m: VideoMeta, privacy: string, size: number, mime: string, o: { publishAt?: string; madeForKids?: boolean; categoryId?: string; origin?: string } = {}): Promise<string> {
  const url = await gresumable(env, 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    snippet: { title: m.title, description: m.description, tags: m.tags, categoryId: o.categoryId || '22' },
    // YouTube accepts a publish time only on a private video
    status: { privacyStatus: o.publishAt ? 'private' : privacy, selfDeclaredMadeForKids: !!o.madeForKids, embeddable: true, ...(o.publishAt ? { publishAt: o.publishAt } : {}) },
  }, size, mime, o.origin);
  await addUsage(env, 'yt_units', 1600);
  return url;
}

export interface MyVideo { id: string; title: string; views: string; privacy: string; at: string }

/** Newest uploads (about 3 quota units): id, title, views, privacy. */
export async function myVideos(env: Env, max = 10): Promise<MyVideo[]> {
  if (await overCap(env)) return [];
  return gcached(env, `videos:${max}`, MEMO_MS, () => myVideosFresh(env, max));
}
async function myVideosFresh(env: Env, max: number): Promise<MyVideo[]> {
  const ch = await gget(env, `${B}/channels?part=contentDetails&mine=true`);
  await addUsage(env, 'yt_units', 1);
  const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) return [];
  const pl = await gget(env, `${B}/playlistItems?part=contentDetails&maxResults=${Math.min(25, Math.max(1, max))}&playlistId=${encodeURIComponent(uploads)}`);
  await addUsage(env, 'yt_units', 1);
  const ids = (pl.items ?? []).map((i: any) => i.contentDetails?.videoId).filter(Boolean).join(',');
  if (!ids) return [];
  const v = await gget(env, `${B}/videos?part=snippet,statistics,status&id=${ids}`);
  await addUsage(env, 'yt_units', 1);
  return (v.items ?? []).map((x: any) => ({ id: String(x.id), title: oneLine(x.snippet?.title, 90), views: String(x.statistics?.viewCount ?? '?'), privacy: String(x.status?.privacyStatus ?? '?'), at: String(x.snippet?.publishedAt ?? '').slice(0, 10) }));
}

export async function videoSnippet(env: Env, id: string): Promise<any | null> {
  const v = await gget(env, `${B}/videos?part=snippet&id=${encodeURIComponent(id)}`);
  await addUsage(env, 'yt_units', 1);
  return v.items?.[0]?.snippet ?? null;
}

/** Changes title/description/tags (and optionally category / language) of one video. YouTube needs the full snippet back, so unchanged parts are copied from the live video. */
export async function updateVideo(env: Env, id: string, snippet: any, next: { title?: string; description?: string; tags?: string[]; categoryId?: string; language?: string }): Promise<void> {
  const lang = next.language ?? snippet.defaultLanguage;
  const body = { id, snippet: { title: next.title ?? snippet.title, description: next.description ?? snippet.description ?? '', tags: next.tags ?? snippet.tags ?? [], categoryId: next.categoryId ?? snippet.categoryId ?? '22', ...(lang ? { defaultLanguage: lang } : {}) } };
  await gput(env, `${B}/videos?part=snippet`, body);
  await addUsage(env, 'yt_units', 50);
}
