import type { Env } from '../types.ts';
import { audit, isStopped } from '../db.ts';
import { validateArgs } from '../lib/validate.ts';
import { randomId } from '../security/auth.ts';
import { getTool } from './registry.ts';

export interface PendingInfo { id: string; preview: string }
export interface ToolResult { ok: boolean; text: string; pending?: PendingInfo }

const APPROVAL_TTL_MS = 10 * 60_000;

/** Names KIRA may never run, whatever the model asks for (money, auth, Stockky trading/admin). */
const BLOCKED = /^(bank|upi|payment|pay_|otp|password|passwd|stockky_(arm|disarm|emergency|close|manual|order|approv|reject|risk|dhan|auth|notify|call))/i;

export async function executeTool(env: Env, name: string, rawArgs: unknown, source: 'ai' | 'owner'): Promise<ToolResult> {
  if (BLOCKED.test(name)) {
    await audit(env, name, 'BLOCKED', 'refused', `source=${source}`);
    return { ok: false, text: 'Ye kaam KIRA ke liye BLOCKED hai (paise/security).' };
  }
  const tool = getTool(name);
  if (!tool) {
    await audit(env, name, '?', 'unknown', `source=${source}`);
    return { ok: false, text: `Mere paas '${name}' naam ka tool nahi hai.` };
  }
  if (await isStopped(env)) return { ok: false, text: 'KIRA STOP mode on hai. "KIRA START" bhejo.' };

  const v = validateArgs(tool.schema, rawArgs);
  if (!v.ok) {
    await audit(env, name, tool.level, 'invalid', v.error);
    return { ok: false, text: `Galat arguments: ${v.error}` };
  }

  if (tool.level === 'L2') {
    const id = randomId(6);
    const preview = tool.preview ? await tool.preview(env, v.value) : `${name} ${JSON.stringify(v.value)}`;
    const now = Date.now();
    await env.DB.prepare('INSERT INTO pending_actions(id,tool,args_json,preview,created_at,expires_at) VALUES(?,?,?,?,?,?)')
      .bind(id, name, JSON.stringify(v.value), preview.slice(0, 1500), now, now + APPROVAL_TTL_MS).run();
    await audit(env, name, 'L2', 'pending', `id=${id}`);
    return { ok: true, text: `Approval chahiye (10 min). Action id: ${id}`, pending: { id, preview } };
  }

  try {
    const text = await tool.run(env, v.value);
    await audit(env, name, tool.level, 'ok', `source=${source}`);
    return { ok: true, text };
  } catch (e) {
    await audit(env, name, tool.level, 'error', String(e));
    return { ok: false, text: 'Tool chalte waqt error aaya.' };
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
  const v = validateArgs(tool.schema, JSON.parse(row.args_json));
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
    return 'Action chalte waqt error aaya.';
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
