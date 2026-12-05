import type { Env } from '../types.ts';
import { gget, gpost, gput, gdelete, gpostRaw } from './client.ts';
import { getSetting, setSetting } from '../db.ts';
import { UNITS_STOP, ytAddSearch, ytAddUnits, ytResetText, ytSearchError, ytUnitsUsed } from './ytquota.ts';
import { redact } from '../security/filter.ts';
import { ToolRefusal } from '../tools/errors.ts';

// v5.2 "YouTube Pro": everything beyond the basic read/upload/edit in youtube.ts. Reads cost 1 quota unit, writes 50 (captions 400). v5.11: a search is no longer 100 units, it is 1 call of its own 100-a-day bucket (see ytquota.ts).
// All text that comes back from YouTube (titles, comments, tags of other creators) is untrusted DATA: it is cleaned here and never obeyed.
const B = 'https://www.googleapis.com/youtube/v3';
const UP = 'https://www.googleapis.com/upload/youtube/v3';
const AN = 'https://youtubeanalytics.googleapis.com/v2/reports';

const clean = (t: unknown, n: number): string => redact(String(t ?? '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').trim()).slice(0, n);
const oneLine = (t: unknown, n: number): string => clean(t, n * 2).replace(/\s+/g, ' ').slice(0, n);

export async function spend(env: Env, units: number): Promise<void> {
  if ((await ytUnitsUsed(env)) + units > UNITS_STOP) throw new ToolRefusal(`Aaj ka YouTube quota lagbhag khatam hai. ${ytResetText()}`);
}
const used = (env: Env, units: number) => ytAddUnits(env, units);
/** One search.list call (its own daily bucket) plus the 1 unit of the follow-up videos.list. Throws a plain sentence when today's searches are used up. */
async function searchGate(env: Env): Promise<void> {
  const e = await ytSearchError(env);
  if (e) throw new ToolRefusal(e);
  await spend(env, 1);
}

export const isVideoId = (s: string): boolean => /^[\w-]{6,20}$/.test(s);
/** Accepts a plain video id or any YouTube link (watch?v=, youtu.be/, shorts/, live/, embed/). Returns '' when it is neither. */
export function videoIdFrom(input: unknown): string {
  const s = String(input ?? '').trim();
  if (isVideoId(s)) return s;
  const m = s.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/live\/|\/embed\/)([\w-]{6,20})/);
  return m ? m[1] : '';
}

export function isoSeconds(d: unknown): number {
  const m = String(d ?? '').match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return 0;
  return (Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}
export const fmtDur = (s: number): string => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + `:${String(x).padStart(2, '0')}`; };
export const compact = (n: unknown): string => {
  const v = Number(n);
  if (!Number.isFinite(v)) return '?';
  return v >= 1e7 ? (v / 1e7).toFixed(1) + ' Cr' : v >= 1e5 ? (v / 1e5).toFixed(1) + ' L' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : String(Math.round(v));
};

// ------------------------------------------------------------------ channel + videos
export interface ChannelInfo { id: string; title: string; description: string; keywords: string; country: string; customUrl: string; subs: string; views: string; videos: string; uploads: string; created: string }

export async function channelInfo(env: Env): Promise<ChannelInfo | null> {
  await spend(env, 1);
  const d = await gget(env, `${B}/channels?part=snippet,statistics,brandingSettings,contentDetails&mine=true`);
  await used(env, 1);
  const c = d.items?.[0];
  if (!c) return null;
  await setSetting(env, 'yt_channel_id', String(c.id));
  const up = String(c.contentDetails?.relatedPlaylists?.uploads ?? '');
  if (up) await setSetting(env, 'yt_uploads_pl', up);
  const s = c.statistics ?? {};
  return {
    id: String(c.id), title: oneLine(c.snippet?.title, 80), description: clean(c.brandingSettings?.channel?.description ?? c.snippet?.description, 1500),
    keywords: oneLine(c.brandingSettings?.channel?.keywords, 400), country: String(c.snippet?.country ?? ''), customUrl: String(c.snippet?.customUrl ?? ''),
    subs: s.hiddenSubscriberCount ? 'hidden' : String(s.subscriberCount ?? '?'), views: String(s.viewCount ?? '?'), videos: String(s.videoCount ?? '?'), uploads: up, created: String(c.snippet?.publishedAt ?? '').slice(0, 10),
  };
}

export interface VideoInfo {
  id: string; title: string; description: string; tags: string[]; categoryId: string; language: string; published: string; publishedAt: string; durationSec: number;
  privacy: string; publishAt: string; views: number; likes: number; comments: number; short: boolean; synthetic: boolean | null;
}
const toInfo = (x: any): VideoInfo => {
  const dur = isoSeconds(x.contentDetails?.duration);
  return {
    id: String(x.id), title: oneLine(x.snippet?.title, 100), description: clean(x.snippet?.description, 4500), tags: (x.snippet?.tags ?? []).map((t: unknown) => oneLine(t, 40)).slice(0, 40),
    categoryId: String(x.snippet?.categoryId ?? ''), language: String(x.snippet?.defaultLanguage ?? x.snippet?.defaultAudioLanguage ?? ''), published: String(x.snippet?.publishedAt ?? '').slice(0, 10), publishedAt: String(x.snippet?.publishedAt ?? ''),
    durationSec: dur, privacy: String(x.status?.privacyStatus ?? '?'), publishAt: String(x.status?.publishAt ?? ''),
    views: Number(x.statistics?.viewCount ?? 0), likes: Number(x.statistics?.likeCount ?? 0), comments: Number(x.statistics?.commentCount ?? 0), short: dur > 0 && dur <= 180,
    synthetic: typeof x.status?.containsSyntheticMedia === 'boolean' ? x.status.containsSyntheticMedia : null,
  };
};

/** Full details of up to 50 videos (1 quota unit). Works for any public video; Boss's own private ones too. */
export async function videoInfos(env: Env, ids: string[]): Promise<VideoInfo[]> {
  const ok = [...new Set(ids.filter(isVideoId))].slice(0, 50);
  if (!ok.length) return [];
  await spend(env, 1);
  const d = await gget(env, `${B}/videos?part=snippet,statistics,contentDetails,status&id=${ok.join(',')}`);
  await used(env, 1);
  return (d.items ?? []).map(toInfo);
}

async function uploadsPlaylist(env: Env): Promise<string> {
  const saved = await getSetting(env, 'yt_uploads_pl');
  if (saved) return saved;
  const c = await channelInfo(env);
  return c?.uploads ?? '';
}

/** Newest uploads with full details (about 2 quota units per 50 videos). */
export async function myUploads(env: Env, max = 25): Promise<VideoInfo[]> {
  const pl = await uploadsPlaylist(env);
  if (!pl) return [];
  const out: VideoInfo[] = [];
  let page = '';
  while (out.length < max) {
    await spend(env, 2);
    const p = await gget(env, `${B}/playlistItems?part=contentDetails&maxResults=${Math.min(50, max - out.length)}&playlistId=${encodeURIComponent(pl)}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
    await used(env, 1);
    const ids = (p.items ?? []).map((i: any) => String(i.contentDetails?.videoId ?? '')).filter(Boolean);
    if (ids.length) out.push(...(await videoInfos(env, ids)));
    page = String(p.nextPageToken ?? '');
    if (!page || !ids.length) break;
  }
  return out.slice(0, max);
}

/** The newest upload id (cheap: 1 quota unit once the uploads playlist id is saved). Used by the new-video watcher. */
export async function latestUploadId(env: Env): Promise<string> {
  const pl = await uploadsPlaylist(env);
  if (!pl) return '';
  await spend(env, 1);
  const p = await gget(env, `${B}/playlistItems?part=contentDetails&maxResults=1&playlistId=${encodeURIComponent(pl)}`);
  await used(env, 1);
  return String(p.items?.[0]?.contentDetails?.videoId ?? '');
}

export function describeVideo(v: VideoInfo, full = false): string {
  const head = `${v.id} | ${v.title} | ${v.short ? 'SHORT' : 'VIDEO'} ${fmtDur(v.durationSec)} | views ${compact(v.views)} | likes ${compact(v.likes)} | comments ${compact(v.comments)} | ${v.privacy}${v.publishAt ? ` (schedule ${v.publishAt.slice(0, 16)})` : ''} | ${v.published}`;
  if (!full) return head;
  return `${head}\nCategory id: ${v.categoryId || '?'} | Language: ${v.language || 'set nahi'} | AI-content flag: ${v.synthetic === null ? 'set nahi' : v.synthetic ? 'haan' : 'nahi'}\nTags (${v.tags.length}): ${v.tags.join(', ') || '(koi nahi)'}\nDescription:\n${v.description.slice(0, 1500) || '(khali)'}`;
}

// ------------------------------------------------------------------ analytics (separate API; its own quota)
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const ANALYTICS_HELP = 'YouTube Analytics ki permission nahi mili. 1) Google Cloud mein "YouTube Analytics API" Enable karo. 2) KIRA app > Settings > "Google jodo" dobara dabao aur Allow karo.';

export async function analyticsQuery(env: Env, o: { start: number; end: number; metrics: string; dimensions?: string; filters?: string; sort?: string; max?: number }): Promise<{ headers: string[]; rows: any[][] }> {
  const q = new URLSearchParams({ ids: 'channel==MINE', startDate: ymd(o.start), endDate: ymd(o.end), metrics: o.metrics });
  if (o.dimensions) q.set('dimensions', o.dimensions);
  if (o.filters) q.set('filters', o.filters);
  if (o.sort) q.set('sort', o.sort);
  if (o.max) q.set('maxResults', String(o.max));
  try {
    const d = await gget(env, `${AN}?${q}`);
    return { headers: (d.columnHeaders ?? []).map((h: any) => String(h.name)), rows: Array.isArray(d.rows) ? d.rows : [] };
  } catch (e) {
    const m = String(e);
    if (/google api (401|403)|insufficient|accessNotConfigured|not been used|disabled/i.test(m)) throw new ToolRefusal(ANALYTICS_HELP);
    if (/google api 400/.test(m)) return { headers: [], rows: [] }; // e.g. a report that is not available for this channel or video
    throw e;
  }
}

const pct = (now: number, before: number): string => (before > 0 ? `${now >= before ? '+' : ''}${Math.round(((now - before) / before) * 100)}%` : now > 0 ? 'naya' : '0%');

/** One readable report: totals vs the period before, top videos, where viewers come from, search words, and (for one video) where viewers leave. Data is 2-3 days behind. */
export async function analyticsReport(env: Env, days: number, videoId = ''): Promise<string> {
  const d = Math.min(90, Math.max(7, Math.round(days) || 28));
  const end = Date.now() - 2 * 86_400_000;
  const start = end - (d - 1) * 86_400_000;
  const pend = start - 86_400_000, pstart = pend - (d - 1) * 86_400_000;
  const vf = videoId ? `video==${videoId}` : '';
  const M = 'views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost,likes,comments,shares';
  // v5.11: since 2025-03-31 (Shorts) and 2026-08-27 (all formats) `views` counts a play from the first frame, so it is no longer comparable with what YouTube pays and reports on.
  // `engagedViews` (playback went past the first frame) is the old meaning. It goes last (column 8). If the API refuses the combination (HTTP 400 comes back as no rows) we ask again without it.
  const run = (metrics: string) => Promise.all([
    analyticsQuery(env, { start, end, metrics, filters: vf || undefined }),
    analyticsQuery(env, { start: pstart, end: pend, metrics, filters: vf || undefined }),
  ]);
  let [cur, prev] = await run(`${M},engagedViews`);
  let engaged = true;
  if (!cur.rows.length) { engaged = false; [cur, prev] = await run(M); }
  const c = cur.rows[0] ?? [], p = prev.rows[0] ?? [];
  if (!cur.rows.length) return `Pichhle ${d} din ka analytics data abhi nahi mila (data 2-3 din late aata hai, ya channel/video par views kam hain).`;
  const n = (a: any[], i: number) => Number(a[i] ?? 0);
  const out: string[] = [`${videoId ? `Video ${videoId}` : 'Channel'} analytics: ${ymd(start)} se ${ymd(end)} (${d} din), pichhle ${d} din se tulna`];
  out.push(`Views ${compact(n(c, 0))} (${pct(n(c, 0), n(p, 0))})${engaged ? ` | Engaged views ${compact(n(c, 8))} (${pct(n(c, 8), n(p, 8))})` : ''} | Watch time ${Math.round(n(c, 1) / 60)} ghante (${pct(n(c, 1), n(p, 1))}) | Avg dekhne ka time ${fmtDur(Math.round(n(c, 2)))} (${pct(n(c, 2), n(p, 2))})`);
  out.push(`Naye subscribers +${n(c, 3)} / -${n(c, 4)} (net ${n(c, 3) - n(c, 4)}) | Likes ${n(c, 5)} | Comments ${n(c, 6)} | Shares ${n(c, 7)}`);
  if (engaged) out.push('(Views = play shuru hote hi gina jata hai, Shorts aur long dono mein. Engaged views = jo pehle frame ke aage tak dekhe gaye: kamai aur zyada tar analytics isi par chalte hain.)');

  const [top, src, terms] = await Promise.all([
    videoId ? Promise.resolve({ headers: [], rows: [] as any[][] }) : analyticsQuery(env, { start, end, metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained', dimensions: 'video', sort: '-views', max: 8 }),
    analyticsQuery(env, { start, end, metrics: 'views,estimatedMinutesWatched', dimensions: 'insightTrafficSourceType', filters: vf || undefined, sort: '-views', max: 8 }),
    analyticsQuery(env, { start, end, metrics: 'views', dimensions: 'insightTrafficSourceDetail', filters: `${vf ? vf + ';' : ''}insightTrafficSourceType==YT_SEARCH`, sort: '-views', max: 10 }),
  ]);
  if (top.rows.length) {
    const titles = new Map((await videoInfos(env, top.rows.map((r) => String(r[0])).filter(isVideoId))).map((v) => [v.id, v.title]));
    out.push('\nTop videos (views | avg dekha %):\n' + top.rows.map((r) => `- ${titles.get(String(r[0])) ?? String(r[0])} | ${compact(r[1])} | ${Math.round(Number(r[4]))}% | +${r[5]} sub`).join('\n'));
  }
  if (src.rows.length) {
    const tot = src.rows.reduce((a, r) => a + Number(r[1] ?? 0), 0) || 1;
    const name: Record<string, string> = { YT_SEARCH: 'YouTube search', SUGGESTED_VIDEO: 'Suggested videos', BROWSE: 'Home/Browse', EXT_URL: 'Bahar ke links', NO_LINK_EMBEDDED: 'Embed/direct', SHORTS: 'Shorts feed', YT_CHANNEL: 'Channel page', NOTIFICATION: 'Notifications', PLAYLIST: 'Playlists', YT_OTHER_PAGE: 'Other YouTube', RELATED_VIDEO: 'Related' };
    out.push('\nViews kahan se aaye:\n' + src.rows.map((r) => `- ${name[String(r[0])] ?? String(r[0])}: ${Math.round((Number(r[1]) / tot) * 100)}%`).join('\n'));
  }
  if (terms.rows.length) out.push('\nLog ye search karke aaye (SEO ke liye keyword):\n' + terms.rows.map((r) => `- ${oneLine(r[0], 60)} (${r[1]})`).join('\n'));
  if (videoId) {
    const ret = await analyticsQuery(env, { start: Date.now() - 400 * 86_400_000, end, metrics: 'audienceWatchRatio', dimensions: 'elapsedVideoTimeRatio', filters: vf, max: 100 });
    if (ret.rows.length >= 10) {
      const byTen = Array.from({ length: 10 }, (_, i) => { const seg = ret.rows.slice(Math.floor((i * ret.rows.length) / 10), Math.floor(((i + 1) * ret.rows.length) / 10)); return Math.round((seg.reduce((a, r) => a + Number(r[1] ?? 0), 0) / Math.max(1, seg.length)) * 100); });
      let worst = 1, drop = 0;
      for (let i = 1; i < byTen.length; i++) if (byTen[i - 1] - byTen[i] > drop) { drop = byTen[i - 1] - byTen[i]; worst = i; }
      out.push(`\nRetention (video ke 10 hisse, % log dekh rahe): ${byTen.join(' > ')}\nSabse bada girna: ${worst * 10}% ke aas-paas (${drop} point). Wahan ka hissa chhota ya tez karo.`);
    }
  }
  return out.join('\n');
}

// ------------------------------------------------------------------ comments
export interface CommentRow { id: string; threadId: string; author: string; text: string; likes: number; replies: number; at: string; image: boolean }
export async function videoComments(env: Env, videoId: string, max = 20, order: 'time' | 'relevance' = 'time'): Promise<CommentRow[]> {
  if (!isVideoId(videoId)) throw new ToolRefusal('Video id galat hai.');
  await spend(env, 1);
  const d = await gget(env, `${B}/commentThreads?part=snippet&videoId=${encodeURIComponent(videoId)}&maxResults=${Math.min(50, Math.max(1, max))}&order=${order}&textFormat=plainText`);
  await used(env, 1);
  return (d.items ?? []).map((t: any) => {
    const sn = t.snippet?.topLevelComment?.snippet ?? {};
    return { id: String(t.snippet?.topLevelComment?.id ?? '').slice(0, 80), threadId: String(t.id ?? '').slice(0, 80), author: oneLine(sn.authorDisplayName, 30), text: oneLine(sn.textOriginal ?? sn.textDisplay, 160), likes: Number(sn.likeCount) || 0, replies: Number(t.snippet?.totalReplyCount) || 0, at: String(sn.publishedAt ?? '').slice(0, 10), image: !!sn.imageUrl }; // imageUrl: a photo or GIF on the comment (YouTube, Nov 2026); only its presence is used
  });
}
export async function setModeration(env: Env, ids: string[], status: 'published' | 'heldForReview' | 'rejected'): Promise<void> {
  await spend(env, 50);
  await gpostRaw(env, `${B}/comments/setModerationStatus?id=${ids.map(encodeURIComponent).join(',')}&moderationStatus=${status}`, '', 'application/json');
  await used(env, 50);
}
export async function deleteComment(env: Env, id: string): Promise<void> {
  await spend(env, 50);
  await gdelete(env, `${B}/comments?id=${encodeURIComponent(id)}`);
  await used(env, 50);
}
export async function postComment(env: Env, videoId: string, text: string): Promise<void> {
  await spend(env, 50);
  await gpost(env, `${B}/commentThreads?part=snippet`, { snippet: { videoId, topLevelComment: { snippet: { textOriginal: text } } } });
  await used(env, 50);
}

// ------------------------------------------------------------------ playlists
export interface PlaylistRow { id: string; title: string; count: number; privacy: string }
export async function myPlaylists(env: Env): Promise<PlaylistRow[]> {
  await spend(env, 1);
  const d = await gget(env, `${B}/playlists?part=snippet,contentDetails,status&mine=true&maxResults=50`);
  await used(env, 1);
  return (d.items ?? []).map((p: any) => ({ id: String(p.id), title: oneLine(p.snippet?.title, 80), count: Number(p.contentDetails?.itemCount) || 0, privacy: String(p.status?.privacyStatus ?? '?') }));
}
export async function createPlaylist(env: Env, title: string, description: string, privacy: string): Promise<string> {
  await spend(env, 50);
  const d = await gpost(env, `${B}/playlists?part=snippet,status`, { snippet: { title, description }, status: { privacyStatus: privacy } });
  await used(env, 50);
  return String(d.id ?? '');
}
export async function playlistAdd(env: Env, playlistId: string, videoId: string): Promise<void> {
  await spend(env, 50);
  await gpost(env, `${B}/playlistItems?part=snippet`, { snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } });
  await used(env, 50);
}
export async function playlistRemove(env: Env, playlistId: string, videoId: string): Promise<boolean> {
  await spend(env, 51);
  const d = await gget(env, `${B}/playlistItems?part=id&playlistId=${encodeURIComponent(playlistId)}&videoId=${encodeURIComponent(videoId)}`);
  await used(env, 1);
  const item = d.items?.[0]?.id;
  if (!item) return false;
  await gdelete(env, `${B}/playlistItems?id=${encodeURIComponent(String(item))}`);
  await used(env, 50);
  return true;
}

// ------------------------------------------------------------------ thumbnail, captions, channel, status, delete
// v5.11: YouTube raised the thumbnail limit from 2 MB to 50 MB (revision history, 2026-09-14). KIRA accepts 10 MB: the picture comes in as base64 inside JSON and a Worker has little memory.
export const THUMB_MAX_BYTES = 10_000_000;
export async function setThumbnail(env: Env, videoId: string, mime: string, bytes: Uint8Array): Promise<void> {
  if (!isVideoId(videoId)) throw new ToolRefusal('Video id galat hai.');
  if (mime !== 'image/jpeg' && mime !== 'image/png') throw new ToolRefusal('Thumbnail sirf JPG ya PNG ho sakta hai.');
  if (!bytes.length || bytes.length > THUMB_MAX_BYTES) throw new ToolRefusal('Thumbnail 10 MB se chhota hona chahiye.');
  await spend(env, 50);
  try { await gpostRaw(env, `${UP}/thumbnails/set?videoId=${encodeURIComponent(videoId)}`, bytes as BodyInit, mime); }
  catch (e) {
    if (/google api 403/.test(String(e))) throw new ToolRefusal('YouTube ne custom thumbnail nahi liya. Channel ka phone verification (youtube.com/verify) chahiye hota hai.');
    throw e;
  }
  await used(env, 50);
}

export async function listCaptions(env: Env, videoId: string): Promise<string[]> {
  await spend(env, 50);
  const d = await gget(env, `${B}/captions?part=snippet&videoId=${encodeURIComponent(videoId)}`);
  await used(env, 50);
  return (d.items ?? []).map((c: any) => `${oneLine(c.snippet?.language, 10)} | ${oneLine(c.snippet?.name, 40) || '(naam nahi)'} | ${c.snippet?.trackKind ?? ''}${c.snippet?.isDraft ? ' | draft' : ''}`);
}
/** Uploads a subtitle file (SRT or plain timed text). Costs 400 quota units, so about 20 a day. */
export async function uploadCaption(env: Env, videoId: string, language: string, name: string, srt: string): Promise<void> {
  await spend(env, 400);
  const boundary = 'kira' + Math.random().toString(36).slice(2, 12);
  const meta = JSON.stringify({ snippet: { videoId, language, name, isDraft: false } });
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n${srt}\r\n--${boundary}--`;
  await gpostRaw(env, `${UP}/captions?uploadType=multipart&part=snippet`, body, `multipart/related; boundary=${boundary}`);
  await used(env, 400);
}

export async function updateChannelBranding(env: Env, next: { description?: string; keywords?: string }): Promise<void> {
  await spend(env, 51);
  const cur = await gget(env, `${B}/channels?part=brandingSettings&mine=true`);
  await used(env, 1);
  const c = cur.items?.[0];
  if (!c) throw new ToolRefusal('Channel nahi mila.');
  const channel = { ...(c.brandingSettings?.channel ?? {}), ...(next.description !== undefined ? { description: next.description } : {}), ...(next.keywords !== undefined ? { keywords: next.keywords } : {}) };
  await gput(env, `${B}/channels?part=brandingSettings`, { id: c.id, brandingSettings: { channel } });
  await used(env, 50);
}

/** Change privacy or schedule a video. A scheduled video must be private until publishAt. */
export async function setVideoStatus(env: Env, id: string, privacy: string, publishAt?: string): Promise<void> {
  await spend(env, 51);
  const cur = await gget(env, `${B}/videos?part=status&id=${encodeURIComponent(id)}`);
  await used(env, 1);
  const s = cur.items?.[0]?.status;
  if (!s) throw new ToolRefusal('Ye video nahi mili.');
  const status: Record<string, unknown> = { privacyStatus: publishAt ? 'private' : privacy, embeddable: s.embeddable ?? true, license: s.license ?? 'youtube', publicStatsViewable: s.publicStatsViewable ?? true, selfDeclaredMadeForKids: s.selfDeclaredMadeForKids ?? false };
  // videos.update(part=status) replaces the status block: copy the AI-content disclosure too, or a privacy change would silently clear it
  if (typeof s.containsSyntheticMedia === 'boolean') status.containsSyntheticMedia = s.containsSyntheticMedia;
  if (publishAt) status.publishAt = publishAt;
  await gput(env, `${B}/videos?part=status`, { id, status });
  await used(env, 50);
}

/** Sets or clears YouTube's "altered or synthetic content" disclosure on a video (status.containsSyntheticMedia). Privacy and schedule stay as they are. */
export async function setSyntheticMedia(env: Env, id: string, synthetic: boolean): Promise<void> {
  await spend(env, 51);
  const cur = await gget(env, `${B}/videos?part=status&id=${encodeURIComponent(id)}`);
  await used(env, 1);
  const s = cur.items?.[0]?.status;
  if (!s) throw new ToolRefusal('Ye video nahi mili.');
  const status: Record<string, unknown> = { privacyStatus: s.privacyStatus ?? 'private', embeddable: s.embeddable ?? true, license: s.license ?? 'youtube', publicStatsViewable: s.publicStatsViewable ?? true, selfDeclaredMadeForKids: s.selfDeclaredMadeForKids ?? false, containsSyntheticMedia: synthetic };
  if (s.publishAt && s.privacyStatus === 'private') status.publishAt = s.publishAt;
  await gput(env, `${B}/videos?part=status`, { id, status });
  await used(env, 50);
}

export async function deleteVideo(env: Env, id: string): Promise<void> {
  await spend(env, 50);
  await gdelete(env, `${B}/videos?id=${encodeURIComponent(id)}`);
  await used(env, 50);
}

// ------------------------------------------------------------------ keyword research (free) and competitor look
/** YouTube's own search-box suggestions: what real people type. No API key, no quota. */
export async function suggestKeywords(q: string, lang = 'hi'): Promise<string[]> {
  const base = q.trim().slice(0, 80);
  if (!base) return [];
  const hl = /^[a-z]{2}(-[A-Z]{2})?$/.test(lang) ? lang : 'hi';
  const asks = [base, `${base} kaise`, `${base} best`, `${base} ${new Date().getFullYear()}`, `${base} in hindi`];
  const got = await Promise.all(asks.map(async (s) => {
    try {
      const r = await fetch(`https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=${hl}&gl=in&q=${encodeURIComponent(s)}`, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return [];
      const j = (await r.json()) as unknown;
      return Array.isArray(j) && Array.isArray(j[1]) ? (j[1] as unknown[]).map((x) => oneLine(x, 80)) : [];
    } catch { return []; }
  }));
  return [...new Set(got.flat().filter(Boolean))].slice(0, 24);
}

export interface RivalRow { id: string; title: string; channel: string; views: number; durationSec: number; tags: string[]; published: string }
/** Top public videos for a search phrase with THEIR tags (YouTube shows other creators' tags to the API). Uses 1 of the 100 daily search calls (plus 1 unit for the details). */
export async function searchRivals(env: Env, q: string, max = 5): Promise<RivalRow[]> {
  await searchGate(env);
  const s = await gget(env, `${B}/search?part=snippet&type=video&regionCode=IN&maxResults=${Math.min(10, Math.max(1, max))}&q=${encodeURIComponent(q.slice(0, 100))}`);
  await ytAddSearch(env);
  const ids = (s.items ?? []).map((i: any) => String(i.id?.videoId ?? '')).filter(Boolean);
  const infos = await videoInfos(env, ids);
  const ch = new Map<string, string>((s.items ?? []).map((i: any) => [String(i.id?.videoId ?? ''), oneLine(i.snippet?.channelTitle, 40)]));
  return infos.map((v) => ({ id: v.id, title: v.title, channel: ch.get(v.id) ?? '', views: v.views, durationSec: v.durationSec, tags: v.tags.slice(0, 10), published: v.published }));
}
export interface Winner { id: string; title: string; channel: string; views: number; perDay: number; ageDays: number; durationSec: number; short: boolean; tags: string[] }
/** Recent top videos of OTHER creators for a search phrase (what is winning right now in a niche). Uses 1 of the 100 daily search calls (plus 1 unit for the details).
 *  Works even when Boss's own channel is dead: it does not read his channel at all. Views per day is views divided by the video's age, so a new hit ranks above an old giant. */
export async function nicheWinners(env: Env, q: string, days = 90, max = 8): Promise<Winner[]> {
  await searchGate(env);
  const after = new Date(Date.now() - Math.min(365, Math.max(7, days)) * 86_400_000).toISOString();
  const s = await gget(env, `${B}/search?part=snippet&type=video&order=viewCount&regionCode=IN&relevanceLanguage=hi&publishedAfter=${encodeURIComponent(after)}&maxResults=${Math.min(15, Math.max(1, max))}&q=${encodeURIComponent(q.slice(0, 100))}`);
  await ytAddSearch(env);
  const ch = new Map<string, string>((s.items ?? []).map((i: any) => [String(i.id?.videoId ?? ''), oneLine(i.snippet?.channelTitle, 40)]));
  const infos = await videoInfos(env, [...ch.keys()].filter(Boolean));
  return infos.map((v) => {
    const age = Math.max(1, (Date.now() - Date.parse(v.published)) / 86_400_000);
    return { id: v.id, title: v.title, channel: ch.get(v.id) ?? '', views: v.views, perDay: Math.round(v.views / age), ageDays: Math.round(age), durationSec: v.durationSec, short: v.short, tags: v.tags.slice(0, 8) };
  }).sort((a, b) => b.perDay - a.perDay);
}
