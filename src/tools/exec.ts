import { KEEP_MIN_CHARS, KEEP_TOOL, keepTitle, saveAnswer } from '../app/results.ts';
import type { Env } from '../types.ts';
import { audit, isStopped } from '../db.ts';
import { validateArgs } from '../lib/validate.ts';
import { randomId } from '../security/auth.ts';
import { getTool } from './registry.ts';
import { FIT_LOCKED_OK } from './fitness.ts';
import { friendlyError } from './errors.ts';
import { pushToDevices } from '../app/push.ts';
import { flagOn } from '../app/openvoice.ts';
import { AUTO_OK, UNTRUSTED_SOURCES, autopilotOn, markTainted, recentlyTainted } from '../app/autopilot.ts';

/** Progress of one turn, for the streaming chat route (/app/chat/stream). */
/** delta = next piece of the final answer text (v4.9); reset = forget the pieces sent so far (the stream broke, the AI starts again). The final event always carries the whole answer. */
export type TurnEvent = { type: 'think'; step: number } | { type: 'tool'; name: string } | { type: 'check' } | { type: 'switch'; failed: string } | { type: 'delta'; text: string } | { type: 'reset' };
export interface PendingInfo { id: string; preview: string }
export interface ToolResult { ok: boolean; text: string; pending?: PendingInfo }

const APPROVAL_TTL_MS = 60 * 60_000; // an approval card stays valid for 1 hour

/** Lock-screen policy (Phase 6): while the phone says it is locked, only these low-risk tools run. Mail, REAL portfolio and every L2 action wait for unlock. */
export const LOCKED_OK = new Set(['get_time', 'set_reminder', 'list_reminders', 'stock_global_cues', 'save_note', 'phone_alarm', 'phone_timer', 'phone_torch', 'task_add', 'habit_log', 'expense_add', 'metric_log', 'journal_add', 'notebox_add', 'my_location', 'phone_maps', 'phone_open_app', ...FIT_LOCKED_OK]);
/** locked: phone is locked. allow: only these tools may run (specialist agent). readOnly: dry run (eval), L0 tools only. unattended: a scheduled automation: reads, drafts and small organizer adds work, anything that reaches people only becomes an approval card, never Autopilot. tainted: text from other people was read this turn. */
/** persona: dashboard AI picker (friday|jarvis|edith), tone only. eval: dry run for the eval suite (nothing saved, no shortcuts run). noReflect: skip the reflection pass (eval A/B). */
export interface ToolCtx { locked?: boolean; allow?: ReadonlySet<string>; readOnly?: boolean; unattended?: boolean; tainted?: boolean; team?: boolean; forceAgent?: string; persona?: string | null; eval?: boolean; noReflect?: boolean; onEvent?: (e: TurnEvent) => void; /** v5.6: run something after the answer is sent (the route's waitUntil). Without it the work is awaited, as before. */ bg?: (p: Promise<unknown>) => void; /** eval multi-turn: earlier turns to use instead of the saved chat history (dry runs only) */ history?: { role: 'user' | 'assistant'; content: string }[] }

/** Names KIRA may never run, whatever the model asks for (money, auth, Stockky trading/admin). */
const BLOCKED = /^(bank|upi|payment|pay_|otp|password|passwd|stockky_(arm|disarm|emergency|close|manual|order|approv|reject|risk|dhan|auth|notify|call))/i;

export async function executeTool(env: Env, name: string, rawArgs: unknown, source: 'ai' | 'owner', ctx: ToolCtx = {}): Promise<ToolResult> {
  if (BLOCKED.test(name)) {
    await audit(env, name, 'BLOCKED', 'refused', `source=${source}`);
    return { ok: false, text: 'Ye kaam KIRA ke liye BLOCKED hai (paise/security).' };
  }
  const tool = getTool(name);
  if (!tool) {
    await audit(env, name, '?', 'unknown', `source=${source}`);
    return { ok: false, text: `Mere paas '${name}' naam ka tool nahi hai.` };
  }
  if (await isStopped(env)) return { ok: false, text: 'KIRA STOP mode on hai. Yahan "KIRA START" likho ya Settings mein START dabao.' };

  if (ctx.allow && !ctx.allow.has(name)) {
    await audit(env, name, tool.level, 'wrong-agent', `source=${source}`);
    return { ok: false, text: 'Ye tool is kaam ke liye allowed nahi hai.' };
  }
  if (ctx.readOnly && tool.level !== 'L0') {
    await audit(env, name, tool.level, 'readonly', `source=${source}`);
    return { ok: false, text: 'Ye dry-run hai, sirf padhne wale kaam chalte hain.' };
  }
  if (ctx.unattended && tool.level === 'L3' && /^(phone_|wa_)/.test(name)) {
    await audit(env, name, tool.level, 'unattended', `source=${source}`);
    return { ok: false, text: 'Automation phone ko seedha nahi chala sakti. Ye kaam approval wale tool se hoga.' };
  }
  if (ctx.locked && !LOCKED_OK.has(name) && !name.startsWith('skill_') && !(await flagOn(env, 'voice_open'))) {
    await audit(env, name, tool.level, 'locked', `source=${source}`);
    return { ok: false, text: 'Phone lock hai, Boss. Ye kaam unlock karne ke baad karungi.' };
  }

  const v = validateArgs(tool.schema, rawArgs);
  if (!v.ok) {
    await audit(env, name, tool.level, 'invalid', v.error);
    return { ok: false, text: `Galat arguments: ${v.error}` };
  }

  if (tool.level === 'L2') {
    const id = randomId(6);
    let preview: string;
    try { preview = tool.preview ? await tool.preview(env, v.value) : `${name} ${JSON.stringify(v.value)}`; }
    catch (e) {
      const msg = friendlyError(e);
      await audit(env, name, 'L2', 'refused', String(e));
      return { ok: false, text: msg ?? 'Ye action taiyar nahi ho paya.' };
    }
    const now = Date.now();
    await env.DB.prepare('INSERT INTO pending_actions(id,tool,args_json,preview,created_at,expires_at) VALUES(?,?,?,?,?,?)')
      .bind(id, name, JSON.stringify(v.value), preview.slice(0, 1500), now, now + APPROVAL_TTL_MS).run();
    await audit(env, name, 'L2', 'pending', `id=${id}`);
    // Autopilot (Boss's own switch, default OFF): the listed send actions run at once, only for a live chat turn Boss started himself.
    const auto = source === 'ai' && AUTO_OK.has(name) && !ctx.unattended && !ctx.readOnly && !ctx.eval && !ctx.team && !ctx.locked && !ctx.tainted
      && (await autopilotOn(env)) && !(await recentlyTainted(env));
    if (auto) {
      const out = await approvePending(env, id);
      await audit(env, name, 'L2', 'autopilot', `id=${id}`);
      return { ok: true, text: `Autopilot ON: kaam ho gaya, approval ki zaroorat nahi padi.\n${preview}\nResult: ${out}` };
    }
    await pushToDevices(env, { title: 'KIRA: approval chahiye', body: preview.slice(0, 150), data: { type: 'approval', id } });
    return { ok: true, text: `Approval chahiye (1 ghanta). Action id: ${id}`, pending: { id, preview } };
  }

  try {
    const text = await tool.run(env, v.value, ctx);
    await audit(env, name, tool.level, 'ok', `source=${source}`);
    // v5.7: long drafts, audits and teammates' answers are also kept in the dashboard's Nateeje tab (an eval dry run keeps nothing)
    if (!ctx.eval && KEEP_TOOL.test(name) && text.length >= KEEP_MIN_CHARS) await saveAnswer(env, { source: name === 'team_ask' ? 'team' : 'tool', title: keepTitle(name, text), text });
    // text from other people is now in play: no Autopilot for the rest of this turn and the next 10 minutes
    if (UNTRUSTED_SOURCES.has(name)) { ctx.tainted = true; if (!ctx.eval) await markTainted(env); }
    return { ok: true, text };
  } catch (e) {
    await audit(env, name, tool.level, 'error', String(e));
    return { ok: false, text: friendlyError(e) ?? 'Tool chalte waqt error aaya.' };
  }
}

/** Runs once: the UPDATE only succeeds while status='pending' and not expired. */
export async function approvePending(env: Env, id: string): Promise<string> {
  const claim = await env.DB.prepare("UPDATE pending_actions SET status='running' WHERE id=? AND status='pending' AND expires_at>?")
    .bind(id, Date.now()).run();
  if ((claim.meta.changes ?? 0) !== 1) return 'Ye action nahi mila, expire ho gaya ya pehle hi chal chuka hai.';
  const row = await env.DB.prepare('SELECT tool,args_json FROM pending_actions WHERE id=?').bind(id).first<{ tool: string; args_json: string }>();
  const tool = row && getTool(row.tool);
  if (!row || !tool) return 'Tool nahi mila.';
  let parsed: unknown = null;
  try { parsed = JSON.parse(row.args_json); } catch { /* validated below as empty args */ }
  const v = validateArgs(tool.schema, parsed);
  if (!v.ok) {
    await env.DB.prepare("UPDATE pending_actions SET status='failed' WHERE id=?").bind(id).run();
    return `Galat arguments: ${v.error}`;
  }
  try {
    const text = await tool.run(env, v.value);
    await env.DB.prepare("UPDATE pending_actions SET status='done' WHERE id=?").bind(id).run();
    await audit(env, row.tool, 'L2', 'approved-ok', `id=${id}`);
    return text;
  } catch (e) {
    await env.DB.prepare("UPDATE pending_actions SET status='failed' WHERE id=?").bind(id).run();
    await audit(env, row.tool, 'L2', 'approved-error', String(e));
    return friendlyError(e) ?? 'Action chalte waqt error aaya.';
  }
}

export async function rejectPending(env: Env, id: string): Promise<string> {
  const r = await env.DB.prepare("UPDATE pending_actions SET status='rejected' WHERE id=? AND status='pending'").bind(id).run();
  if ((r.meta.changes ?? 0) === 1) { await audit(env, 'pending', 'L2', 'rejected', `id=${id}`); return 'Theek hai, cancel kar diya.'; }
  return 'Ye action pending nahi hai.';
}

export async function listPending(env: Env): Promise<PendingInfo[]> {
  const { results } = await env.DB.prepare("SELECT id,preview FROM pending_actions WHERE status='pending' AND expires_at>? ORDER BY created_at")
    .bind(Date.now()).all<PendingInfo>();
  return results;
}

export async function expirePending(env: Env): Promise<void> {
  await env.DB.prepare("UPDATE pending_actions SET status='expired' WHERE status='pending' AND expires_at<=?").bind(Date.now()).run();
}
