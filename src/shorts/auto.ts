import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';
import { alertBoss } from '../alert.ts';
import { istDateKey } from '../lib/time.ts';
import { dispatchConfigured, triggerShort } from './dispatch.ts';
import { sendReview } from './review.ts';
import type { ShortRow } from './store.ts';

// Do Shorts roz: har ek ka tay samay. 30 min pehle Telegram par approval; jawab na mile to samay par apne-aap public.
const KEY = 'shorts_pending';
const MIN = 60_000;
export interface Pending { id: number; at: number; asked: boolean; tries: number; quality?: unknown; notes?: unknown }

export async function getPending(env: Env): Promise<Pending[]> {
  try { const v = JSON.parse((await getSetting(env, KEY)) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
const save = (env: Env, v: Pending[]) => setSetting(env, KEY, JSON.stringify(v.slice(-20)));
export async function dropPending(env: Env, id: number): Promise<void> { await save(env, (await getPending(env)).filter((p) => p.id !== id)); }

/** Agla khali slot (IST), kam se kam 35 min aage. Setting `shorts_slots`, default "13:00,19:00". */
export function nextSlot(slots: string, taken: number[], now: number): number {
  const list = slots.split(',').map((x) => x.trim()).filter((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)).sort();
  const use = list.length ? list : ['13:00', '19:00'];
  for (let d = 0; d < 14; d++) {
    const day = istDateKey(new Date(now + d * 86_400_000));
    for (const s of use) {
      const at = Date.parse(`${day}T${s}:00+05:30`);
      if (at >= now + 35 * MIN && !taken.includes(at)) return at;
    }
  }
  return now + 35 * MIN;
}

/** false = auto approve band hai (ya GitHub token nahi): purana manual review chalega. */
export async function scheduleShort(env: Env, r: ShortRow, quality: unknown, notes: unknown, now = Date.now()): Promise<boolean> {
  if (!dispatchConfigured(env) || (await getSetting(env, 'shorts_auto')) === 'off') return false;
  const list = await getPending(env);
  const at = nextSlot((await getSetting(env, 'shorts_slots')) ?? '', list.map((p) => p.at), now);
  await save(env, [...list, { id: r.id, at, asked: false, tries: 0, quality, notes }]);
  return true;
}

/** Boss ne "Public karo" dabaya: turant publish, aur fail ho to tick dobara koshish karega. */
export async function approveNow(env: Env, r: ShortRow, now = Date.now()): Promise<{ ok: boolean; message: string }> {
  const res = await triggerShort(env, { publish_id: r.video_id });
  if (!res.ok) return res;
  await env.DB.prepare("UPDATE shorts SET privacy='publishing' WHERE id=?").bind(r.id).run();
  await save(env, [...(await getPending(env)).filter((p) => p.id !== r.id), { id: r.id, at: now + 20 * MIN, asked: true, tries: 1 }]);
  return res;
}

export async function autoPublishTick(env: Env, now = Date.now()): Promise<void> {
  const list = await getPending(env);
  if (!list.length) return;
  const keep: Pending[] = [];
  for (const p of list) {
    const r = await env.DB.prepare('SELECT * FROM shorts WHERE id=?').bind(p.id).first<ShortRow>();
    if (!r || (r.privacy !== 'private' && r.privacy !== 'publishing')) continue; // public ya reject: hamesha ke liye hata do
    if (now >= p.at) {
      if (p.tries >= 3) {
        await env.DB.prepare("UPDATE shorts SET privacy='private' WHERE id=?").bind(p.id).run();
        await alertBoss(env, 'short_publish_failed', `Short #${p.id} public nahi ho paayi. YouTube Studio se dekho: https://youtu.be/${r.video_id}`, { force: true });
        continue;
      }
      if ((await triggerShort(env, { publish_id: r.video_id })).ok) await env.DB.prepare("UPDATE shorts SET privacy='publishing' WHERE id=?").bind(p.id).run();
      keep.push({ ...p, asked: true, tries: p.tries + 1, at: now + 20 * MIN });
    } else if (!p.asked && now >= p.at - 30 * MIN) {
      const time = new Date(p.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
      await sendReview(env, r, p.quality, p.notes, `${time} par apne-aap public ho jayegi (rokna ho to Reject).`);
      keep.push({ ...p, asked: true });
    } else keep.push(p);
  }
  await save(env, keep);
}
