// "Yeh jawab galat tha" (v4.3). Boss presses 👎 under an answer (dashboard) or sends /galat (Telegram / command box).
// The row keeps the question, the answer, which tools / provider / specialist / persona produced it, and an optional note.
// Rows are exported as eval cases (GET /app/feedback/eval), so a real miss becomes a permanent test in the eval suite.
import type { Env } from '../types.ts';
import { redact } from '../security/filter.ts';

export type Verdict = 'bad' | 'good';
export type FbStatus = 'new' | 'eval' | 'fixed' | 'ignored';
export interface FbRow {
  id: number; ts: number; verdict: Verdict; question: string; answer: string; note: string;
  tools: string[]; provider: string; agent: string; persona: string; path: string; source: string; status: FbStatus;
}
interface FbDb { id: number; ts: number; verdict: string; question: string; answer: string; note: string; tools: string; provider: string; agent: string; persona: string; path: string; source: string; status: string }

const KEEP = 500; // newest rows kept; the table can never grow without limit
const STATUSES: readonly FbStatus[] = ['new', 'eval', 'fixed', 'ignored'];
const clip = (v: unknown, n: number) => redact(String(v ?? '')).replace(/\u0000/g, '').trim().slice(0, n);
const word = (v: unknown, n = 24) => String(v ?? '').replace(/[^a-z0-9_:. -]/gi, '').slice(0, n);

export interface FbInput { question?: unknown; answer?: unknown; verdict?: unknown; note?: unknown; meta?: unknown; source?: string }

/** Save one feedback row. Throws a plain Error (message for Boss) when the input is unusable. */
export async function addFeedback(env: Env, i: FbInput): Promise<number> {
  const question = clip(i.question, 1000);
  if (!question) throw new Error('Sawaal khali hai, feedback save nahi hua.');
  const m = (i.meta && typeof i.meta === 'object' ? i.meta : {}) as Record<string, unknown>;
  const path = word(m.path);
  // A shortcut answer can hold real portfolio / money numbers, so only the question is kept for those (a wrong shortcut is about what Boss said).
  const answer = path === 'fast' ? '(shortcut answer not stored)' : clip(i.answer, 1500);
  const tools = Array.isArray(m.tools) ? m.tools.slice(0, 12).map((t) => word(t, 40)).filter(Boolean) : [];
  const verdict: Verdict = i.verdict === 'good' ? 'good' : 'bad';
  const r = await env.DB.prepare('INSERT INTO feedback(ts,verdict,question,answer,note,tools,provider,agent,persona,path,source,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(Date.now(), verdict, question, answer, clip(i.note, 500), JSON.stringify(tools), word(m.provider, 60), word(m.agent), word(m.persona), path, word(i.source ?? 'app', 12), 'new').run();
  await env.DB.prepare('DELETE FROM feedback WHERE id < (SELECT MAX(id) - ? FROM feedback)').bind(KEEP).run();
  return Number(r.meta.last_row_id);
}

const toRow = (r: FbDb): FbRow => {
  let tools: string[] = [];
  try { const t = JSON.parse(r.tools); if (Array.isArray(t)) tools = t.map(String); } catch { /* old or hand-edited row */ }
  return { ...r, tools, verdict: r.verdict === 'good' ? 'good' : 'bad', status: (STATUSES as readonly string[]).includes(r.status) ? (r.status as FbStatus) : 'new' };
};

export async function listFeedback(env: Env, status?: string, limit = 50): Promise<FbRow[]> {
  const n = Math.max(1, Math.min(200, Math.trunc(limit) || 50));
  const st = (STATUSES as readonly string[]).includes(String(status)) ? String(status) : null;
  const q = st ? env.DB.prepare('SELECT * FROM feedback WHERE status=? ORDER BY id DESC LIMIT ?').bind(st, n) : env.DB.prepare('SELECT * FROM feedback ORDER BY id DESC LIMIT ?').bind(n);
  return (await q.all<FbDb>()).results.map(toRow);
}

export async function feedbackCounts(env: Env): Promise<Record<string, number>> {
  const { results } = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM feedback GROUP BY status').all<{ status: string; n: number }>();
  return Object.fromEntries(results.map((r) => [r.status, Number(r.n)]));
}

export async function setFeedbackStatus(env: Env, id: number, status: string): Promise<boolean> {
  if (!(STATUSES as readonly string[]).includes(status) || !Number.isInteger(id)) return false;
  const r = await env.DB.prepare('UPDATE feedback SET status=? WHERE id=?').bind(status, id).run();
  return Number(r.meta.changes) > 0;
}

export async function deleteFeedback(env: Env, id: number): Promise<boolean> {
  if (!Number.isInteger(id)) return false;
  return Number((await env.DB.prepare('DELETE FROM feedback WHERE id=?').bind(id).run()).meta.changes) > 0;
}

/** Eval-suite cases made from the "bad" rows. A bad answer says what was wrong, not what is right, so the case carries no expected answer:
 *  the runner shows the old and the new answer side by side and fails only if KIRA still gives the same answer. Add `expect` fields by hand to make it strict. */
export async function evalExport(env: Env, mark = false): Promise<{ version: 1; cases: unknown[] }> {
  const { results } = await env.DB.prepare("SELECT * FROM feedback WHERE verdict='bad' AND status IN ('new','eval') ORDER BY id").all<FbDb>();
  const cases = results.map(toRow).map((r) => ({
    id: `fb-${r.id}`, tags: ['feedback'], prompt: r.question, ...(r.persona ? { persona: r.persona } : {}),
    expect: { differs_from_bad: true },
    review: r.note || 'add expect fields: what should the right answer contain?',
    observed_bad: { answer: r.answer, tools: r.tools, agent: r.agent, provider: r.provider, path: r.path },
  }));
  if (mark && results.length) await env.DB.prepare("UPDATE feedback SET status='eval' WHERE verdict='bad' AND status='new'").run();
  return { version: 1, cases };
}

/** `/galat [note]`: mark the last answer wrong without touching the screen. Uses the newest question + answer pair in the chat history. */
export async function galatCommand(env: Env, note: string, source = 'cmd'): Promise<string> {
  const a = await env.DB.prepare("SELECT id,content FROM messages WHERE role='assistant' ORDER BY id DESC LIMIT 1").first<{ id: number; content: string }>();
  if (!a) return 'Abhi koi jawab hi nahi hai jo galat ho.';
  const q = await env.DB.prepare("SELECT content FROM messages WHERE role='user' AND id < ? ORDER BY id DESC LIMIT 1").bind(a.id).first<{ content: string }>();
  if (!q) return 'Is jawab ka sawaal nahi mila.';
  const fast = a.content.startsWith('(Boss ko REAL portfolio');
  const id = await addFeedback(env, { question: q.content, answer: a.content, note, source, meta: fast ? { path: 'fast' } : {} });
  return `Note kar liya (#${id}). Ye galat jawab ab eval suite ka hissa ban sakta hai.`;
}

export async function feedbackSummary(env: Env): Promise<string> {
  const c = await feedbackCounts(env);
  const rows = await listFeedback(env, 'new', 5);
  const head = `Galat jawab: ${c.new ?? 0} naye, ${c.eval ?? 0} eval mein, ${c.fixed ?? 0} theek kiye.`;
  return rows.length ? `${head}\n${rows.map((r) => `#${r.id} ${r.question.slice(0, 70)}${r.note ? ` (${r.note.slice(0, 50)})` : ''}`).join('\n')}` : head;
}
