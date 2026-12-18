import type { Env } from '../types.ts';
import { DAYS, isDay } from './plan.ts';
import { cleanIdea } from './ideas.ts';

// v5.16 Shorts: start the "Daily YouTube Short" GitHub workflow from KIRA (the video itself is rendered on GitHub; a Worker cannot run Chromium/ffmpeg).
// prepare = make a Short in advance for the queue (no upload now); post_queued = upload one that was made in advance. Any other request makes a NEW Short and never uses the queue.
export interface ShortRequest { topic?: string; idea?: string; idea_id?: number; day?: string; dry_run?: boolean; force?: boolean; trending?: boolean; publish_id?: string; prepare?: boolean; post_queued?: boolean }
export const WORKFLOW_FILE = 'shorts.yml';

export function dispatchConfigured(env: Env): boolean { return !!env.GITHUB_TOKEN && /^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPO ?? ''); }

/** Never throws. Returns a plain sentence Boss can read. */
export async function triggerShort(env: Env, req: ShortRequest = {}): Promise<{ ok: boolean; message: string }> {
  if (!dispatchConfigured(env)) return { ok: false, message: 'Short abhi shuru nahi kar sakti: GITHUB_TOKEN aur GITHUB_REPO (owner/repo) secrets set nahi hain. docs/SHORTS.md dekho. (Roz ka Short GitHub par apne-aap chalta hai, yeh sirf "abhi banao" button ke liye hai.)' };
  const day = (req.day ?? '').toLowerCase().slice(0, 3);
  if (day && !isDay(day)) return { ok: false, message: `Din galat hai. Inme se ek likho: ${DAYS.join(', ')}` };
  const idea = cleanIdea(req.idea ?? req.topic);
  const inputs = { topic: '', idea, idea_id: Number.isInteger(req.idea_id) && (req.idea_id as number) > 0 ? String(req.idea_id) : '', day, dry_run: req.dry_run ? 'true' : 'false', force: req.force ? 'true' : 'false', trending: req.trending ? 'true' : 'false', ...(req.publish_id ? { publish_id: req.publish_id } : {}), ...(req.prepare ? { prepare: 'true' } : {}), ...(req.post_queued ? { post_queued: 'true' } : {}) };
  try {
    const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json', 'user-agent': 'kira' },
      body: JSON.stringify({ ref: env.GITHUB_REF || 'main', inputs }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 204) {
      if (req.prepare) return { ok: true, message: 'Aage ke liye Short banana shuru ho gaya. Banne mein 8-15 minute lagte hain; ban jaye to dashboard ki queue mein dikhega, upload apne samay par hoga.' };
      if (req.post_queued) return { ok: true, message: 'Queue wala Short abhi upload ho raha hai. Ho jaye to review ke liye bata dungi.' };
      return { ok: true, message: `Naya Short shuru ho gaya${inputs.dry_run === 'true' ? ' (dry run, upload nahi hoga)' : ''}. Banne mein 8-15 minute lagte hain; ban jaye to yahin bata dungi.` };
    }
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'GitHub ne token mana kar diya. Token mein is repo ke liye "Actions: Read and write" permission chahiye.' };
    if (res.status === 404) return { ok: false, message: `GitHub par ${WORKFLOW_FILE} ya repo nahi mila. GITHUB_REPO aur GITHUB_REF (branch) check karo.` };
    if (res.status === 422) return { ok: false, message: `GitHub ne ref "${env.GITHUB_REF || 'main'}" par workflow nahi kholi. Branch ka naam GITHUB_REF mein sahi rakho.` };
    return { ok: false, message: `GitHub ne ${res.status} diya. Thodi der baad try karo.` };
  } catch {
    return { ok: false, message: 'GitHub tak pahunch nahi paayi. Thodi der baad try karo.' };
  }
}
