import type { Env } from '../types.ts';
import { getSetting } from '../db.ts';
import { istParts } from '../friday/schedule.ts';
import { clip } from '../life/store.ts';
import { igStatus } from './client.ts';
import { brandText, dailyCfg } from './daily.ts';
import { dayNumber, extraPillar, PILLARS } from './brand.ts';
import { markPillarUsed, siteLive } from './sitelive.ts';
import { addPool, cleanNote, COVER_MIME, poolStock, TG_MAX_BYTES, videoNotes } from './pool.ts';
import { isRepeat } from './unique.ts';
import { shortsRefs } from './refs.ts';
import { manualDelivered } from './manual.ts';
import { research } from './research.ts';

// v5.19 AUTO MEDIA. Boss asked for "I do nothing": the photos and reels are made by the GitHub pipeline (shorts/brandmedia/), not sent by hand.
// KIRA (this Worker) is the planner: she knows the brand, the topic of the day, what YouTube Shorts are doing and what was made recently.
// The pipeline asks GET /ingest/igmedia/plan, makes exactly what is missing (a photo card = Playwright picture, a Reel = Hindi voice + animated slides + music), sends each file to Boss's Telegram chat
// (silently, only to get a file id), and registers it with POST /ingest/igmedia. From there it is the normal pool and the normal daily autopilot. Both routes use INGEST_KEY (ingest.ts).

export const AHEAD_DAYS = 2; // keep this many days of stock, so one missed GitHub run never empties the page
export const MAX_PHOTOS_PER_RUN = 6, MAX_REELS_PER_RUN = 3; // the workflow runs 4 times a day

export interface Brief { kind: 'image' | 'video'; pillar: string; title: string; angle: string; refs: { titles: string[]; tags: string[]; ideas: string[] }; n: number; format?: 'tips' | 'story'; brief?: string; like?: string; research?: string; urgent?: boolean; site?: string }
export interface Plan { on: boolean; reason: string; brand: string; avoid: string[]; used?: string[]; briefs: Brief[] }

export const autogenOn = async (env: Env): Promise<boolean> => (await getSetting(env, 'ig_autogen')) !== '0';

export async function autogenPlan(env: Env, now = Date.now()): Promise<Plan> {
  const none = (reason: string): Plan => ({ on: false, reason, brand: '', avoid: [], briefs: [] });
  const cfg = await dailyCfg(env);
  if (!cfg.on) return none('autopilot OFF');
  if (!(await autogenOn(env))) return none('auto media OFF');
  if (!(await igStatus(env)).connected) return none('Instagram not connected');
  const stock = await poolStock(env);
  const needPhotos = Math.min(MAX_PHOTOS_PER_RUN, Math.max(0, cfg.photos * AHEAD_DAYS - stock.image));
  const needReels = Math.min(MAX_REELS_PER_RUN, Math.max(0, cfg.reels * AHEAD_DAYS - stock.video));
  if (!needPhotos && !needReels) return none('stock is enough');
  const { day } = istParts(now);
  const base = dayNumber(day) + stock.image + stock.video; // moves on as stock is added, so the topics keep changing
  const briefs: Brief[] = [];
  const learned = await research(env, now);
  const live = await siteLive(env, now); // v5.24: what is running on the website right now (null when the website is not connected)
  let usedLive = false;
  const mk = async (kind: 'image' | 'video', i: number): Promise<void> => {
    let p = PILLARS[(base + i * 2 + (kind === 'video' ? 3 : 0)) % PILLARS.length];
    const lp = kind === 'video' && i === 0 && live?.pillar ? extraPillar(live.pillar) : null; // the first reel is about the open lucky draw / the website change, only while it is true
    if (lp) { p = lp; usedLive = true; }
    const r = await shortsRefs(env, p, now).catch(() => ({ titles: [], tags: [], ideas: [], source: 'none' as const }));
    briefs.push({ kind, pillar: p.id, title: p.title, angle: p.angle, refs: { titles: r.titles, tags: r.tags, ideas: r.ideas }, n: i, ...(learned ? { research: learned } : {}), ...(live ? { site: live.text } : {}), ...(kind === 'video' && i === 0 && stock.video === 0 ? { urgent: true } : {}) });
  };
  for (let i = 0; i < needPhotos; i++) await mk('image', i);
  for (let i = 0; i < needReels; i++) await mk('video', i);
  if (live) await markPillarUsed(env, usedLive ? live : { ...live, pillar: null }, now).catch(() => undefined);
  const recent = (await env.DB.prepare("SELECT note FROM ig_pool WHERE note<>'' ORDER BY id DESC LIMIT 14").all<{ note: string }>()).results.map((r) => clip(r.note, 90));
  return { on: true, reason: 'ok', brand: (await brandText(env, cfg, now)).slice(0, 2600), avoid: recent, used: await videoNotes(env), briefs };
}

export interface AddBody { kind?: unknown; file_id?: unknown; unique_id?: unknown; thumb?: unknown; size?: unknown; note?: unknown; manual?: unknown; cover?: unknown }
/** The pipeline registers a file it already sent to Boss's chat. Returns the pool id (null = already known). */
export async function autogenAdd(env: Env, b: AddBody): Promise<number | null> {
  const kind = b.kind === 'video' ? 'video' : b.kind === 'image' ? 'image' : null;
  const id = String(b.file_id ?? ''), uq = String(b.unique_id ?? '');
  if (!kind || !/^[\w-]{10,200}$/.test(id) || !/^[\w-]{4,100}$/.test(uq)) throw new Error('bad media');
  const size = Number(b.size) || 0;
  if (size > TG_MAX_BYTES) throw new Error('file too large for Telegram bot download (20 MB)');
  const thumb = /^[\w-]{10,200}$/.test(String(b.thumb ?? '')) ? String(b.thumb) : '';
  const note = cleanNote(String(b.note ?? ''));
  // the same reel is never kept twice (Boss's own "banao" request is exempt: he asked for exactly that)
  if (kind === 'video' && b.manual !== true && isRepeat(note, await videoNotes(env))) return null;
  const added = await addPool(env, { kind, src: 'tg', ref: id, uniq: `tg:${uq}`, thumb, mime: kind === 'video' ? (b.cover === true ? COVER_MIME : 'video/mp4') : 'image/jpeg', size, note });
  // v5.22: a file made for Boss's own "Photo banao / Reel banao" click goes to the front and shows up in the dashboard. It is never posted here.
  if (added !== null && b.manual === true) await manualDelivered(env, added, kind);
  return added;
}
