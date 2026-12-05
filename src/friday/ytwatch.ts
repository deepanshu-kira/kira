import type { Env } from '../types.ts';
import { getSetting, setSetting, audit } from '../db.ts';
import { isConnected } from '../google/client.ts';
import { latestUploadId, videoInfos, compact, fmtDur } from '../google/ytx.ts';
import { proactive } from './notify.ts';

/** Minutes 10-14 and 40-44 of every hour: not a mail tick, so the 5-minute cron stays light. Twice an hour is about 100 quota units a day. */
export const isYtTick = (min: number): boolean => Math.floor(min / 5) % 6 === 2;

/**
 * New-upload watcher (v5.2). Plain code, no AI. When Boss uploads a video (from the app, YouTube Studio or anywhere), KIRA tells him once
 * and offers the SEO + analytics follow-up. The first run only remembers the newest video (no flood). Returns true when it actually checked.
 */
export async function ytWatch(env: Env): Promise<boolean> {
  if ((await getSetting(env, 'job_ytwatch')) === 'off') return false;
  if (!(await isConnected(env))) return false;
  try {
    const id = await latestUploadId(env);
    if (!id) return false;
    const last = await getSetting(env, 'yt_last_video');
    if (last === null || last === undefined || last === '') { await setSetting(env, 'yt_last_video', id); return true; }
    if (last === id) return true;
    const v = (await videoInfos(env, [id]))[0];
    await proactive(env, 'youtube', `Nayi video mili, Boss: "${(v?.title ?? id).slice(0, 80)}" (${v?.short ? 'Short' : 'Video'} ${v ? fmtDur(v.durationSec) : ''}, ${v?.privacy ?? '?'}, ${v ? compact(v.views) : '?'} views).\nBolo "is video ka SEO kar do" to main title, description aur tags sudhar dungi (id ${id}). Abhi kuch badla nahi hai.`, 'normal', { inline_keyboard: [[{ text: 'SEO sudharo', callback_data: `seo:${id}` }]] });
    await setSetting(env, 'yt_last_video', id); // send first, then remember: a failed send is retried on the next check
    await audit(env, 'yt_watch', 'L0', 'new-video', id);
    return true;
  } catch (e) {
    console.error('yt watch failed', String(e).slice(0, 160)); // quota, Google login or network: stays silent, the Google-login notice is already sent by the mail watcher
    return false;
  }
}
