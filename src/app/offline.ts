// Offline sync: the phone app writes entries while it has no internet ("kharcha 200 chai", "2 glass paani", "weight 73.5").
// When the net is back it sends them here. Each entry is replayed with the time it was made (so "kal" and "aaj" mean what Boss meant),
// through the SAME plain-code functions the chat and dashboard use. No AI call.
//
// Dedupe: every entry has its own id. The id is CLAIMED (INSERT OR IGNORE into offline_seen) before the entry is applied, so a retry that
// arrives while the first try is still running, or after it finished, cannot save it twice. If applying fails in a way worth retrying
// (database down) the claim is released again, so the next retry can still save it. A refusal ("samajh nahi aaya") is final: the claim stays.
import type { Env } from '../types.ts';
import { ToolRefusal } from '../tools/errors.ts';
import { quickEntry } from '../life/quick.ts';
import { parseQuickEntry } from '../life/logic.ts';
import { logWater, logWeight } from '../fitness/actions.ts';

export interface SyncResult { id: string; ok: boolean; retry: boolean; say: string }

export const OFFLINE_MAX_ITEMS = 50;
export const OFFLINE_MAX_AGE = 30 * 86_400_000;
const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
export const ALREADY = 'pehle se save hai';

async function apply(env: Env, kind: string, it: any, ts: number): Promise<string> {
  if (kind === 'say') {
    const text = String(it.text ?? '').slice(0, 300);
    const q = parseQuickEntry(text);
    if (!q) throw new ToolRefusal(`"${text.slice(0, 40)}" samajh nahi aaya, save nahi hua.`);
    if (q.kind === 'pomo' || q.kind === 'pomo_stop') throw new ToolRefusal('Pomodoro offline nahi chalta.');
    return quickEntry(env, text, { locked: it.locked === true }, ts);
  }
  if (kind === 'water') return logWater(env, it.n, ts);
  if (kind === 'weight') return logWeight(env, it.kg, undefined, ts);
  throw new ToolRefusal('Ye kism offline save nahi hoti.');
}

/** Applies a batch (max 50) in order. Never throws: every item gets its own result. */
export async function syncOffline(env: Env, items: unknown, now = Date.now()): Promise<SyncResult[]> {
  if (!Array.isArray(items)) return [];
  const out: SyncResult[] = [];
  for (const it of items.slice(0, OFFLINE_MAX_ITEMS)) {
    const id = String(it?.id ?? '');
    if (!ID_RE.test(id)) { out.push({ id, ok: false, retry: false, say: 'id galat hai' }); continue; }
    const kind = String(it?.kind ?? '');
    const ts = Number(it?.ts);
    if (!Number.isFinite(ts) || ts > now + 600_000 || ts < now - OFFLINE_MAX_AGE) { out.push({ id, ok: false, retry: false, say: 'entry bahut purani (30 din se zyada) ya time galat, save nahi hui.' }); continue; }
    if (!['say', 'water', 'weight'].includes(kind)) { out.push({ id, ok: false, retry: false, say: 'Ye kism offline save nahi hoti.' }); continue; }
    let claimed = false;
    try {
      const c = await env.DB.prepare('INSERT OR IGNORE INTO offline_seen(id,ts) VALUES(?,?)').bind(id, now).run();
      if (!c.meta?.changes) { out.push({ id, ok: true, retry: false, say: ALREADY }); continue; }
      claimed = true;
      const say = await apply(env, kind, it, ts);
      out.push({ id, ok: true, retry: false, say });
    } catch (e) {
      if (e instanceof ToolRefusal) { out.push({ id, ok: false, retry: false, say: e.message }); continue; }
      console.error('offline sync item failed', String(e).slice(0, 160));
      if (claimed) await env.DB.prepare('DELETE FROM offline_seen WHERE id=?').bind(id).run().catch(() => null);
      out.push({ id, ok: false, retry: true, say: 'server par dikkat, dobara koshish hogi.' });
    }
  }
  return out;
}
