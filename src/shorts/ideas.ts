import type { Env } from '../types.ts';

// v5.16.1 Shorts: Boss's own ideas for the daily Short. Oldest queued idea is used first; each is used once.
export interface IdeaRow { id: number; text: string; status: 'queued' | 'used' | 'dropped'; created_at: number; used_day: string }
export const MAX_IDEA_CHARS = 1500;
export const MAX_QUEUED = 50;

export const cleanIdea = (v: unknown): string => (typeof v === 'string' ? v : '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_IDEA_CHARS);

/** Adds an idea to the queue. Same text already waiting = no duplicate. Returns why when it cannot. */
export async function addIdea(env: Env, raw: unknown, now = Date.now()): Promise<{ ok: true; idea: IdeaRow; duplicate: boolean } | { ok: false; error: string }> {
  const text = cleanIdea(raw);
  if (text.length < 8) return { ok: false, error: 'Idea thoda aur likho (kam se kam 8 akshar).' };
  const same = await env.DB.prepare("SELECT * FROM short_ideas WHERE status='queued' AND text=?").bind(text).first<IdeaRow>();
  if (same) return { ok: true, idea: same, duplicate: true };
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM short_ideas WHERE status='queued'").first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_QUEUED) return { ok: false, error: `Queue mein ${MAX_QUEUED} idea pehle se hain. Kuch hata do.` };
  const r = await env.DB.prepare("INSERT INTO short_ideas(text,status,created_at) VALUES(?,'queued',?)").bind(text, now).run();
  const idea = (await env.DB.prepare('SELECT * FROM short_ideas WHERE id=?').bind(Number(r.meta.last_row_id)).first<IdeaRow>())!;
  return { ok: true, idea, duplicate: false };
}

export async function listIdeas(env: Env, status: 'queued' | 'recent' = 'queued', limit = 30): Promise<IdeaRow[]> {
  const q = status === 'queued' ? "SELECT * FROM short_ideas WHERE status='queued' ORDER BY id LIMIT ?" : "SELECT * FROM short_ideas WHERE status!='queued' ORDER BY id DESC LIMIT ?";
  return (await env.DB.prepare(q).bind(Math.max(1, Math.min(60, limit))).all<IdeaRow>()).results;
}

/** The oldest queued idea. `skip` = ideas already used by a Short that is made but still waiting for its upload (they are not marked used yet). */
export async function nextIdea(env: Env, skip: number[] = []): Promise<IdeaRow | null> {
  const ids = skip.filter((n) => Number.isInteger(n) && n > 0).slice(0, 20);
  const not = ids.length ? ` AND id NOT IN (${ids.map(() => '?').join(',')})` : '';
  return env.DB.prepare(`SELECT * FROM short_ideas WHERE status='queued'${not} ORDER BY id LIMIT 1`).bind(...ids).first<IdeaRow>();
}

export async function getIdea(env: Env, id: number): Promise<IdeaRow | null> {
  return env.DB.prepare('SELECT * FROM short_ideas WHERE id=?').bind(id).first<IdeaRow>();
}

/** Only a queued idea can be dropped. Returns whether one was. */
export async function dropIdea(env: Env, id: number): Promise<boolean> {
  const r = await env.DB.prepare("UPDATE short_ideas SET status='dropped' WHERE id=? AND status='queued'").bind(id).run();
  return Number(r.meta.changes ?? 0) > 0;
}

export async function markIdeaUsed(env: Env, id: number, istDay: string): Promise<void> {
  await env.DB.prepare("UPDATE short_ideas SET status='used', used_day=? WHERE id=? AND status='queued'").bind(istDay, id).run();
}
