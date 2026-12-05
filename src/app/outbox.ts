import type { Env } from '../types.ts';
import { pushToDevices } from './push.ts';

const TTL_MS = 10 * 60_000;

/** Queue a command for the phone, and nudge it with a data push. Returns the outbox id. */
export async function enqueue(env: Env, kind: string, payload: Record<string, unknown>): Promise<number> {
  const r = await env.DB.prepare('INSERT INTO outbox(kind,payload,created_at) VALUES(?,?,?)').bind(kind, JSON.stringify(payload), Date.now()).run();
  await pushToDevices(env, { data: { type: 'outbox' } });
  return Number(r.meta.last_row_id);
}

/** The phone claims everything queued (each row is handed out once). Rows older than 10 minutes are expired instead. */
export async function claimOutbox(env: Env): Promise<{ id: number; kind: string; payload: unknown }[]> {
  const now = Date.now();
  await env.DB.prepare("UPDATE outbox SET status='expired', payload=CASE WHEN payload LIKE '%yt_upload%' THEN '{\"action\":\"yt_upload\"}' ELSE payload END WHERE status='queued' AND created_at<=?").bind(now - TTL_MS).run();
  const { results } = await env.DB.prepare("UPDATE outbox SET status='claimed' WHERE status='queued' RETURNING id,kind,payload").all<{ id: number; kind: string; payload: string }>();
  const out: { id: number; kind: string; payload: unknown }[] = [];
  for (const r of results) {
    // rows are already marked 'claimed': one unreadable payload must not throw away the others
    try { out.push({ id: r.id, kind: r.kind, payload: JSON.parse(r.payload) }); }
    catch { await env.DB.prepare("UPDATE outbox SET status='failed', note='payload kharab' WHERE id=? AND status='claimed'").bind(r.id).run(); }
  }
  return out;
}

export async function finishOutbox(env: Env, id: number, ok: boolean, note: string): Promise<void> {
  await env.DB.prepare("UPDATE outbox SET status=?, note=?, payload=CASE WHEN payload LIKE '%yt_upload%' THEN '{\"action\":\"yt_upload\"}' ELSE payload END WHERE id=? AND status='claimed'").bind(ok ? 'done' : 'failed', note.slice(0, 200), id).run();
}
