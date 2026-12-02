import type { Env } from '../types.ts';
import { gget } from './client.ts';
import { addUsage, getUsage, getSetting, setSetting } from '../db.ts';
import { redact } from '../security/filter.ts';

const DAILY_UNIT_CAP = 9000; // Google default is 10,000 units/day
const B = 'https://www.googleapis.com/youtube/v3';

/** Channel stats + last 5 uploads. Costs about 3 quota units. */
export async function channelSummary(env: Env): Promise<string> {
  if ((await getUsage(env, 'yt_units')) > DAILY_UNIT_CAP) return 'Aaj ka YouTube quota lagbhag khatam hai, kal try karte hain.';
  const ch = await gget(env, `${B}/channels?part=snippet,statistics,contentDetails&mine=true`);
  await addUsage(env, 'yt_units', 1);
  const c = ch.items?.[0];
  if (!c) return 'Is Google account par koi YouTube channel nahi mila.';
  const s = c.statistics ?? {};
  let out = `Channel: ${c.snippet?.title}\nSubscribers: ${s.hiddenSubscriberCount ? 'hidden' : s.subscriberCount}\nTotal views: ${s.viewCount}\nVideos: ${s.videoCount}`;
  const uploads = c.contentDetails?.relatedPlaylists?.uploads;
  if (uploads) {
    const pl = await gget(env, `${B}/playlistItems?part=contentDetails&maxResults=5&playlistId=${encodeURIComponent(uploads)}`);
    await addUsage(env, 'yt_units', 1);
    const ids = (pl.items ?? []).map((i: any) => i.contentDetails?.videoId).filter(Boolean).join(',');
    if (ids) {
      const v = await gget(env, `${B}/videos?part=snippet,statistics&id=${ids}`);
      await addUsage(env, 'yt_units', 1);
      out += '\nLatest videos:\n' + (v.items ?? []).map((x: any) =>
        `- ${x.snippet?.title} | views ${x.statistics?.viewCount ?? '?'} | likes ${x.statistics?.likeCount ?? '?'} | comments ${x.statistics?.commentCount ?? '?'}`).join('\n');
    }
  }
  return out;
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
