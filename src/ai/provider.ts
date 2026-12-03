import type { Env } from '../types.ts';
import { bumpUsage, getUsage, getSetting, setSetting } from '../db.ts';
import { redact } from '../security/filter.ts';
import { mergeTurns, type ChatMsg } from './turns.ts';

export interface GenOpts {
  system: string;
  messages: ChatMsg[];
  tier: 'fast' | 'reason';
  json?: boolean;
  maxTokens?: number;
}
export class AIUnavailable extends Error {}
class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status; }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callGemini(env: Env, model: string, o: GenOpts, turns: ChatMsg[]): Promise<string> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY! },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: o.system }] },
      contents: turns.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
      generationConfig: {
        temperature: 0.6,
        maxOutputTokens: o.maxTokens ?? 1024,
        ...(o.json ? { responseMimeType: 'application/json' } : {}),
      },
    }),
  });
  if (!res.ok) throw new HttpError(res.status, (await res.text()).slice(0, 200));
  const data = (await res.json()) as any;
  const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? '').join('');
  if (!text) throw new HttpError(502, 'empty gemini reply');
  return text;
}

async function callGroq(env: Env, o: GenOpts, turns: ChatMsg[]): Promise<string> {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.GROQ_API_KEY}` },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      model: env.GROQ_MODEL,
      temperature: 0.6,
      max_tokens: o.maxTokens ?? 1024,
      messages: [{ role: 'system', content: o.system }, ...turns],
      ...(o.json ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!res.ok) throw new HttpError(res.status, (await res.text()).slice(0, 200));
  const data = (await res.json()) as any;
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new HttpError(502, 'empty groq reply');
  return text;
}

async function callCloudflare(env: Env, o: GenOpts, turns: ChatMsg[]): Promise<string> {
  const ai = env.AI as unknown as { run?: (model: string, input: unknown) => Promise<any> } | undefined;
  if (!ai || typeof ai.run !== 'function') throw new HttpError(503, 'cloudflare ai binding missing');
  const out = await ai.run(env.CF_CHAT_MODEL || CF_DEFAULT_MODEL, {
    messages: [{ role: 'system', content: o.system }, ...turns],
    max_tokens: o.maxTokens ?? 1024,
    temperature: 0.6,
  });
  const text = typeof out === 'string' ? out : out?.response ?? out?.result?.response;
  if (!text || typeof text !== 'string') throw new HttpError(502, 'empty cloudflare reply');
  return text;
}

/** Retry 429/5xx once with backoff; other errors surface immediately. */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof HttpError && (e.status === 429 || e.status >= 500)) {
      await sleep(700);
      return await fn();
    }
    throw e;
  }
}

// ---- Provider registry, order, on/off and health (all editable from the dashboard "AI" tab) ----
export const CF_DEFAULT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const PROVIDER_NAMES = ['gemini', 'groq', 'cloudflare'] as const;
export type ProviderName = (typeof PROVIDER_NAMES)[number];
const COOLDOWN_MS = 5 * 60_000; // after a rate-limit/quota/server failure the provider is skipped for 5 minutes

interface ProviderState { lastOk?: number; lastErr?: string; lastErrAt?: number; cooldownUntil?: number; lastModel?: string; fails?: number }
type StateMap = Partial<Record<ProviderName, ProviderState>>;

const hasKey = (env: Env, n: ProviderName): boolean =>
  n === 'gemini' ? !!env.GEMINI_API_KEY : n === 'groq' ? !!env.GROQ_API_KEY : !!(env.AI && typeof (env.AI as any).run === 'function');
const capOf = (env: Env, n: ProviderName): number =>
  n === 'gemini' ? Number(env.AI_DAILY_CAP || 800) : n === 'groq' ? Number(env.GROQ_DAILY_CAP || 800) : Number(env.CF_DAILY_CAP || 300);

export async function getOrder(env: Env): Promise<ProviderName[]> {
  const saved = ((await getSetting(env, 'ai_order')) ?? '').split(',').map((x) => x.trim()).filter((x): x is ProviderName => (PROVIDER_NAMES as readonly string[]).includes(x));
  const uniq = [...new Set(saved)];
  return [...uniq, ...PROVIDER_NAMES.filter((n) => !uniq.includes(n))];
}
async function getOff(env: Env): Promise<Set<string>> {
  return new Set(((await getSetting(env, 'ai_off')) ?? '').split(',').map((x) => x.trim()).filter(Boolean));
}
async function getState(env: Env): Promise<StateMap> {
  try { return JSON.parse((await getSetting(env, 'ai_state')) ?? '{}') as StateMap; } catch { return {}; }
}
async function patchState(env: Env, n: ProviderName, p: ProviderState): Promise<void> {
  try {
    const all = await getState(env);
    all[n] = { ...(all[n] ?? {}), ...p };
    await setSetting(env, 'ai_state', JSON.stringify(all));
  } catch { /* status is best effort, never break an AI call */ }
}

export async function setOrder(env: Env, order: string[]): Promise<ProviderName[]> {
  const clean = order.filter((x): x is ProviderName => (PROVIDER_NAMES as readonly string[]).includes(x));
  const full = [...new Set(clean), ...PROVIDER_NAMES.filter((n) => !clean.includes(n))];
  await setSetting(env, 'ai_order', full.join(','));
  return full;
}
export async function setEnabled(env: Env, name: string, on: boolean): Promise<void> {
  if (!(PROVIDER_NAMES as readonly string[]).includes(name)) return;
  const off = await getOff(env);
  if (on) off.delete(name); else off.add(name);
  await setSetting(env, 'ai_off', [...off].join(','));
  if (on) await patchState(env, name as ProviderName, { cooldownUntil: 0 });
}

const isTransient = (e: unknown) => e instanceof HttpError && (e.status === 429 || e.status === 408 || e.status >= 500);

/** One provider = a list of attempts (Gemini tries its reason model, then its fast model). Returns text + the model label. */
async function runProvider(env: Env, n: ProviderName, o: GenOpts, turns: ChatMsg[]): Promise<{ text: string; label: string }> {
  if (n === 'gemini') {
    const models = o.tier === 'reason' ? [env.MODEL_REASON, env.MODEL_FAST] : [env.MODEL_FAST];
    let last: unknown = new Error('no gemini model');
    for (const model of models) {
      try {
        await bumpUsage(env, 'gemini');
        return { text: await withRetry(() => callGemini(env, model, o, turns)), label: `gemini:${model}` };
      } catch (e) { last = e; }
    }
    throw last;
  }
  await bumpUsage(env, n);
  if (n === 'groq') return { text: await withRetry(() => callGroq(env, o, turns)), label: 'groq' };
  return { text: await withRetry(() => callCloudflare(env, o, turns)), label: `cloudflare:${env.CF_CHAT_MODEL || CF_DEFAULT_MODEL}` };
}

/**
 * Failover chain. The whole prompt (system + history + tool results) is handed to the next AI whenever the current one
 * is over its daily cap, rate-limited, down, or in cooldown. Default order: Gemini -> Groq -> Cloudflare Workers AI.
 */
export async function generate(env: Env, o: GenOpts): Promise<{ text: string; provider: string }> {
  const turns = mergeTurns(o.messages.map((m) => ({ role: m.role, content: redact(m.content) })));
  const system = redact(o.system);
  const opts = { ...o, system };
  const errors: string[] = [];
  const order = await getOrder(env), off = await getOff(env), state = await getState(env);
  const now = Date.now();

  // pass 1 skips providers that are cooling down; pass 2 (last resort) tries them anyway
  for (const pass of [1, 2]) {
    for (const n of order) {
      if (off.has(n) || !hasKey(env, n)) continue;
      const cooling = (state[n]?.cooldownUntil ?? 0) > now;
      if (pass === 1 && cooling) { errors.push(`${n}: cooldown`); continue; }
      if (pass === 2 && !cooling) continue;
      if ((await getUsage(env, n)) >= capOf(env, n)) { if (pass === 1) errors.push(`${n}: daily cap`); continue; }
      try {
        const r = await runProvider(env, n, opts, turns);
        await patchState(env, n, { lastOk: Date.now(), lastModel: r.label, fails: 0, cooldownUntil: 0 });
        return { text: r.text, provider: r.label };
      } catch (e) {
        const msg = String(e).slice(0, 160);
        errors.push(`${n}: ${msg}`);
        await patchState(env, n, { lastErr: msg, lastErrAt: Date.now(), fails: (state[n]?.fails ?? 0) + 1, ...(isTransient(e) ? { cooldownUntil: Date.now() + COOLDOWN_MS } : {}) });
      }
    }
  }
  console.error('AI unavailable', errors.join(' | '));
  throw new AIUnavailable(errors.join(' | ') || 'no provider configured or daily cap reached');
}

export interface AIInfo {
  name: ProviderName; label: string; configured: boolean; enabled: boolean; position: number;
  used: number; cap: number; model: string; status: 'ok' | 'cooldown' | 'off' | 'no-key' | 'capped';
  lastOk: number | null; lastErr: string | null; lastErrAt: number | null; cooldownUntil: number | null;
}
const LABELS: Record<ProviderName, string> = { gemini: 'Google Gemini', groq: 'Groq', cloudflare: 'Cloudflare Workers AI' };

/** What the dashboard "AI" tab shows: every AI KIRA knows, in failover order, with today's use and health. */
export async function aiStatus(env: Env): Promise<AIInfo[]> {
  const order = await getOrder(env), off = await getOff(env), state = await getState(env), now = Date.now();
  const out: AIInfo[] = [];
  for (const [i, n] of order.entries()) {
    const used = await getUsage(env, n), cap = capOf(env, n), st = state[n] ?? {}, configured = hasKey(env, n), enabled = !off.has(n);
    const cooling = (st.cooldownUntil ?? 0) > now;
    out.push({
      name: n, label: LABELS[n], configured, enabled, position: i + 1, used, cap,
      model: n === 'gemini' ? `${env.MODEL_REASON} / ${env.MODEL_FAST}` : n === 'groq' ? String(env.GROQ_MODEL) : (env.CF_CHAT_MODEL || CF_DEFAULT_MODEL),
      status: !configured ? 'no-key' : !enabled ? 'off' : used >= cap ? 'capped' : cooling ? 'cooldown' : 'ok',
      lastOk: st.lastOk ?? null, lastErr: st.lastErr ?? null, lastErrAt: st.lastErrAt ?? null, cooldownUntil: cooling ? st.cooldownUntil ?? null : null,
    });
  }
  return out;
}

/** Dashboard "Test" button: one tiny call to ONE provider, no failover, so Boss sees exactly whether that AI works. */
export async function testProvider(env: Env, name: string): Promise<{ ok: boolean; text: string }> {
  if (!(PROVIDER_NAMES as readonly string[]).includes(name)) return { ok: false, text: 'Aisa koi AI nahi.' };
  const n = name as ProviderName;
  if (!hasKey(env, n)) return { ok: false, text: 'Iski key/binding set nahi hai.' };
  try {
    const r = await runProvider(env, n, { system: 'Reply with the single word: pong', messages: [{ role: 'user', content: 'ping' }], tier: 'fast', maxTokens: 20 }, [{ role: 'user', content: 'ping' }]);
    await patchState(env, n, { lastOk: Date.now(), lastModel: r.label, fails: 0, cooldownUntil: 0 });
    return { ok: true, text: `${r.label} chal raha hai: "${r.text.trim().slice(0, 40)}"` };
  } catch (e) {
    const msg = String(e).slice(0, 160);
    await patchState(env, n, { lastErr: msg, lastErrAt: Date.now() });
    return { ok: false, text: msg };
  }
}
