import type { Env } from '../types.ts';
import { audit, getSetting, isStopped, setSetting } from '../db.ts';
import { dispatchConfigured } from '../shorts/dispatch.ts';
import { istParts } from '../friday/schedule.ts';
import { brandText, dailyCfg } from './daily.ts';
import { dayNumber, PILLARS } from './brand.ts';
import { cleanNote, getPoolItem, mediaUrl, pinPool, poolStock, videoNotes } from './pool.ts';
import { shortsRefs } from './refs.ts';
import { research } from './research.ts';
import type { Plan } from './autogen.ts';
import { clip } from '../life/store.ts';

// v5.22 MANUAL MEDIA. Boss taps "Photo banao" or "Reel banao" in the dashboard (his own confirmed click). KIRA starts the same GitHub pipeline as the daily auto media
// (shorts/brandmedia, workflow brandmedia.yml) but for exactly ONE item of that kind, even while the daily autopilot is OFF.
// The finished file is registered into the pool at the FRONT of the line ("pehle ye"). It is NOT posted by this feature: Boss reads it, then taps "Abhi post karo" (or leaves it for the autopilot).
// The topic is stored here and handed to the pipeline by the Worker (the pipeline never takes a topic from a URL), and the plan route only answers while Boss's request is fresh.

export const MANUAL_WORKFLOW = 'brandmedia.yml';
export type ManualKind = 'photo' | 'reel';
export const MANUAL_KINDS: ManualKind[] = ['photo', 'reel'];
export const PLAN_WINDOW_MS = 60 * 60_000; // the pipeline may ask for the plan this long after the click
export const LATE_AFTER_MS = 35 * 60_000; // nothing arrived after this long: tell Boss to look at the GitHub log
export const COOLDOWN_MS = 90_000; // double taps and bots: one request per kind per 90 seconds
const key = (k: ManualKind, part: 'at' | 'topic' | 'item' | 'format' | 'like'): string => `ig_manual_${k}_${part}`;
export const poolKind = (k: ManualKind): 'image' | 'video' => (k === 'photo' ? 'image' : 'video');
export const isManualKind = (x: unknown): x is ManualKind => x === 'photo' || x === 'reel';

export type ReelFormat = 'auto' | 'tips' | 'story'; // v5.23: Boss's pick for a reel: tips (Ara explains), story (business kahani with characters), auto (about one in three is a story)
export const cleanFormat = (x: unknown): ReelFormat => (x === 'tips' || x === 'story' ? x : 'auto');

export const MAX_BRIEF = 1500;
/** Boss's description keeps its lines and its length (a pool note is cut to 300 characters; a description must not be). */
export const cleanBrief = (x: unknown): string => String(x ?? '').replace(/<[^>]*>/g, ' ').replace(/https?:\/\/\S+/gi, ' ').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_BRIEF);

export interface ManualState { state: 'idle' | 'making' | 'ready' | 'late'; at: number; topic: string; item: { id: number; note: string } | null }

export async function manualState(env: Env, k: ManualKind, now = Date.now()): Promise<ManualState> {
  const at = Number(await getSetting(env, key(k, 'at'))) || 0;
  const topic = (await getSetting(env, key(k, 'topic'))) ?? '';
  if (!at) return { state: 'idle', at: 0, topic: '', item: null };
  const id = Number(await getSetting(env, key(k, 'item'))) || 0;
  if (id) {
    const it = await getPoolItem(env, id);
    if (it && it.status === 'new') return { state: 'ready', at, topic, item: { id: it.id, note: it.note } };
    return { state: 'idle', at: 0, topic: '', item: null }; // posted, deleted or reserved: nothing waits any more
  }
  return { state: now - at > LATE_AFTER_MS ? 'late' : 'making', at, topic, item: null };
}

export interface Result { ok: boolean; message: string }

/** Starts the pipeline for ONE photo or ONE reel. Never throws; returns a plain sentence for Boss. */
export async function triggerManual(env: Env, k: ManualKind, topicRaw: unknown, now = Date.now(), formatRaw?: unknown, likeRaw?: unknown): Promise<Result> {
  if (await isStopped(env)) return { ok: false, message: 'STOP mode on hai.' };
  if (!dispatchConfigured(env)) return { ok: false, message: 'Abhi shuru nahi kar sakti: GITHUB_TOKEN aur GITHUB_REPO (owner/repo) secrets set nahi hain. INGEST_KEY, KIRA_URL aur baaki GitHub secrets bhi chahiye (docs/INSTAGRAM_DAILY.md).' };
  if (!env.INGEST_KEY || env.INGEST_KEY.length < 16) return { ok: false, message: 'INGEST_KEY secret set nahi hai, pipeline KIRA se baat nahi kar paayegi.' };
  const cur = await manualState(env, k, now);
  if (cur.state === 'making') return { ok: false, message: `${k === 'photo' ? 'Photo' : 'Reel'} abhi ban rahi hai. Ban jaye tab dobara dabao (ya ${Math.ceil((LATE_AFTER_MS - (now - cur.at)) / 60_000)} minute baad).` };
  const last = Number(await getSetting(env, key(k, 'at'))) || 0;
  if (now - last < COOLDOWN_MS) return { ok: false, message: 'Thoda ruko, abhi hi dabaya tha.' };
  const topic = cleanBrief(topicRaw), like = cleanBrief(likeRaw);
  await setSetting(env, key(k, 'like'), like);
  // the request is written BEFORE the call, so a second tap cannot start a second run
  await setSetting(env, key(k, 'at'), String(now));
  await setSetting(env, key(k, 'topic'), topic);
  await setSetting(env, key(k, 'format'), k === 'reel' ? cleanFormat(formatRaw) : 'auto');
  await setSetting(env, key(k, 'item'), '0');
  try {
    const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${MANUAL_WORKFLOW}/dispatches`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json', 'user-agent': 'kira' },
      body: JSON.stringify({ ref: env.GITHUB_REF || 'main', inputs: { manual: k, dry: 'false' } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 204) {
      await audit(env, 'instagram_manual', 'L2', k, 'Boss ka apna click');
      return { ok: true, message: k === 'photo' ? 'Photo banana shuru. 2-4 minute mein taiyar ho jayegi, yahin dikhegi.' : 'Reel banana shuru. 6-12 minute lagte hain, ban jaye to yahin dikhegi.' };
    }
    await setSetting(env, key(k, 'at'), '0');
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'GitHub ne token mana kar diya. Token mein is repo ke liye "Actions: Read and write" chahiye.' };
    if (res.status === 404) return { ok: false, message: `GitHub par ${MANUAL_WORKFLOW} ya repo nahi mila. GITHUB_REPO aur GITHUB_REF check karo.` };
    if (res.status === 422) return { ok: false, message: `GitHub ne workflow nahi kholi (422). Nayi ${MANUAL_WORKFLOW} repo mein push hui hai? Branch: ${env.GITHUB_REF || 'main'}.` };
    return { ok: false, message: `GitHub ne ${res.status} diya. Thodi der baad try karo.` };
  } catch {
    await setSetting(env, key(k, 'at'), '0');
    return { ok: false, message: 'GitHub tak pahunch nahi paayi. Thodi der baad try karo.' };
  }
}

/** Boss gives up waiting ("Rukavat hatao"): clears the request so a new one can start. A file that arrives later still lands in the normal pool. */
export async function clearManual(env: Env, k: ManualKind): Promise<void> {
  await setSetting(env, key(k, 'at'), '0');
  await setSetting(env, key(k, 'topic'), '');
  await setSetting(env, key(k, 'like'), '');
  await setSetting(env, key(k, 'item'), '0');
}

/** The ONE brief for the pipeline. Only while Boss's request is fresh and nothing was delivered for it yet. */
export async function manualPlan(env: Env, k: ManualKind, now = Date.now()): Promise<Plan> {
  const none = (reason: string): Plan => ({ on: false, reason, brand: '', avoid: [], briefs: [] });
  const st = await manualState(env, k, now);
  if (!st.at || st.state === 'idle' || st.state === 'ready') return none('no manual request');
  if (now - st.at > PLAN_WINDOW_MS) return none('request expired');
  const cfg = await dailyCfg(env);
  const stock = await poolStock(env);
  const { day } = istParts(now);
  const p = PILLARS[(dayNumber(day) + stock.image + stock.video + (k === 'reel' ? 3 : 1)) % PILLARS.length];
  const r = await shortsRefs(env, p, now).catch(() => ({ titles: [], tags: [], ideas: [], source: 'none' as const }));
  const fmt = k === 'reel' ? cleanFormat(await getSetting(env, key(k, 'format'))) : 'auto';
  const like = (await getSetting(env, key(k, 'like'))) ?? '';
  const own = st.topic || like;
  const learned = own ? '' : await research(env, now);
  const angle = st.topic ? `${p.angle} BOSS'S TOPIC FOR THIS ONE (use it as the main idea): ${st.topic}` : p.angle;
  const recent = (await env.DB.prepare("SELECT note FROM ig_pool WHERE note<>'' ORDER BY id DESC LIMIT 14").all<{ note: string }>()).results.map((x) => clip(x.note, 90));
  return { on: true, reason: 'manual', brand: (await brandText(env, cfg, now)).slice(0, 2600), avoid: own ? [] : recent, used: own || k !== 'reel' ? [] : await videoNotes(env), briefs: [{ kind: poolKind(k), pillar: p.id, title: p.title, angle, refs: { titles: r.titles, tags: r.tags, ideas: r.ideas }, n: 0, ...(fmt === 'auto' ? {} : { format: fmt }), ...(st.topic ? { brief: st.topic } : {}), ...(like ? { like } : {}), ...(learned ? { research: learned } : {}) }] };
}

/** Called when the pipeline registers a file for a manual request: the item goes to the front of the pool and the dashboard shows it. */
export async function manualDelivered(env: Env, poolId: number, kind: 'image' | 'video', now = Date.now()): Promise<boolean> {
  const k: ManualKind = kind === 'image' ? 'photo' : 'reel';
  const st = await manualState(env, k, now);
  if (!st.at || st.state === 'idle' || st.state === 'ready' || now - st.at > PLAN_WINDOW_MS) return false;
  await pinPool(env, poolId, now);
  await setSetting(env, key(k, 'item'), String(poolId));
  await audit(env, 'instagram_manual', 'L2', `${k} ready`, `#${poolId}`);
  return true;
}

/** Same-origin address for the dashboard preview (the dashboard CSP only allows 'self' for pictures and video). Link items have no preview. */
export async function previewPath(env: Env, poolId: number, now = Date.now()): Promise<{ path: string; kind: 'image' | 'video' } | null> {
  const it = await getPoolItem(env, poolId);
  if (!it || it.src !== 'tg' || (it.status !== 'new' && it.status !== 'reserved')) return null;
  const u = new URL(await mediaUrl(env, it, now));
  return { path: u.pathname + u.search, kind: it.kind };
}
