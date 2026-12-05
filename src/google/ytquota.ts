import type { Env } from '../types.ts';
import { addUsageOn, getUsageOn } from '../db.ts';
import { istClock, nextPtMidnightMs, ptDateKey } from '../lib/time.ts';

// v5.11 YouTube quota, as Google documents it (developers.google.com/youtube/v3/determine_quota_cost and the API revision history):
//  - since 2026-06-01 `search.list` and `videos.insert` each have their OWN bucket (default 100 calls a day, every call counts 1);
//  - everything else shares 10,000 units a day (reads 1, most writes 50, captions 400);
//  - a video upload cost about 1600 units until 2025-12-04 and about 100 units after that (only matters in legacy mode);
//  - the day ends at midnight PACIFIC time (about 1:30 PM IST in winter, 12:30 PM in summer), not at midnight IST.
// Counters live in ai_usage under their own names (ytq_*), keyed by the Pacific date. The old `yt_units` rows are no longer used.
// If a project is still on the old single bucket (Google Cloud Console > Quotas shows search costing units), set YT_QUOTA_MODE=legacy:
// then a search or an upload is counted as 100 units of the shared bucket instead.
export const UNITS_STOP = 9500;      // stop a little before Google's 10,000 units a day
export const UNITS_CAP = 10_000;
export const LEGACY_CALL_UNITS = 100;

const P_UNITS = 'ytq_units', P_SEARCH = 'ytq_search', P_UPLOAD = 'ytq_upload';

export const legacyQuota = (env: Env): boolean => String(env.YT_QUOTA_MODE ?? '').trim().toLowerCase() === 'legacy';
const capOf = (v: unknown): number => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 100_000 ? n : 100; };
export const searchCap = (env: Env): number => capOf(env.YT_SEARCH_DAILY);
export const uploadCap = (env: Env): number => capOf(env.YT_UPLOAD_DAILY);
/** Stop 5% (at least one call) before the limit, because Google's own counter can be a call ahead of ours. */
const stopAt = (cap: number): number => Math.max(1, cap - Math.max(1, Math.round(cap * 0.05)));

const day = (): string => ptDateKey();
export const ytUnitsUsed = (env: Env): Promise<number> => getUsageOn(env, P_UNITS, day());
export const ytSearchUsed = (env: Env): Promise<number> => getUsageOn(env, P_SEARCH, day());
export const ytUploadUsed = (env: Env): Promise<number> => getUsageOn(env, P_UPLOAD, day());

export const ytAddUnits = (env: Env, n: number): Promise<void> => addUsageOn(env, P_UNITS, n, day());
/** One search.list call: its own bucket (or 100 shared units in legacy mode). */
export const ytAddSearch = (env: Env): Promise<void> => (legacyQuota(env) ? ytAddUnits(env, LEGACY_CALL_UNITS) : addUsageOn(env, P_SEARCH, 1, day()));
/** One videos.insert call: its own bucket (or 100 shared units in legacy mode). */
export const ytAddUpload = (env: Env): Promise<void> => (legacyQuota(env) ? ytAddUnits(env, LEGACY_CALL_UNITS) : addUsageOn(env, P_UPLOAD, 1, day()));

export const ytResetText = (now: number = Date.now()): string => `Quota ${istClock(nextPtMidnightMs(now))} IST par reset hota hai (Pacific time ki raat 12 baje).`;

/** '' when one more search fits, otherwise the sentence to show. */
export async function ytSearchError(env: Env): Promise<string> {
  if (legacyQuota(env)) return (await ytUnitsUsed(env)) + LEGACY_CALL_UNITS + 1 > UNITS_STOP ? `Aaj ka YouTube quota search ke liye kaafi nahi bacha. ${ytResetText()}` : '';
  const cap = searchCap(env), used = await ytSearchUsed(env);
  return used >= stopAt(cap) ? `Aaj ki YouTube search limit lagbhag khatam hai (${used}/${cap} search). ${ytResetText()}` : '';
}
/** '' when one more upload fits, otherwise the sentence to show. */
export async function ytUploadError(env: Env): Promise<string> {
  if (legacyQuota(env)) return (await ytUnitsUsed(env)) + LEGACY_CALL_UNITS > UNITS_STOP ? `Aaj ka YouTube quota upload ke liye kaafi nahi bacha (ek upload ${LEGACY_CALL_UNITS} units leta hai). ${ytResetText()}` : '';
  const cap = uploadCap(env), used = await ytUploadUsed(env);
  return used >= stopAt(cap) ? `Aaj ke YouTube upload ki limit khatam (${used}/${cap}). ${ytResetText()}` : '';
}

export interface QuotaStatus { units: number; units_cap: number; search: number; search_cap: number; upload: number; upload_cap: number; mode: 'granular' | 'legacy'; reset_ist: string }
export async function ytQuotaStatus(env: Env): Promise<QuotaStatus> {
  const [units, search, upload] = await Promise.all([ytUnitsUsed(env), ytSearchUsed(env), ytUploadUsed(env)]);
  return { units, units_cap: UNITS_CAP, search, search_cap: searchCap(env), upload, upload_cap: uploadCap(env), mode: legacyQuota(env) ? 'legacy' : 'granular', reset_ist: istClock(nextPtMidnightMs()) };
}
