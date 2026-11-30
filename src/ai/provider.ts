import type { Env } from '../types.ts';
import { bumpUsage, getUsage } from '../db.ts';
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

/** Gemini first (reason model -> fast model), then Groq. Counts calls per day. */
export async function generate(env: Env, o: GenOpts): Promise<{ text: string; provider: string }> {
  const turns = mergeTurns(o.messages.map((m) => ({ role: m.role, content: redact(m.content) })));
  const system = redact(o.system);
  const opts = { ...o, system };
  const errors: string[] = [];

  if (env.GEMINI_API_KEY && (await getUsage(env, 'gemini')) < Number(env.AI_DAILY_CAP || 800)) {
    const models = o.tier === 'reason' ? [env.MODEL_REASON, env.MODEL_FAST] : [env.MODEL_FAST];
    for (const model of models) {
      try {
        await bumpUsage(env, 'gemini');
        return { text: await withRetry(() => callGemini(env, model, opts, turns)), provider: `gemini:${model}` };
      } catch (e) {
        errors.push(`gemini ${model}: ${String(e).slice(0, 120)}`);
      }
    }
  }
  if (env.GROQ_API_KEY && (await getUsage(env, 'groq')) < Number(env.GROQ_DAILY_CAP || 800)) {
    try {
      await bumpUsage(env, 'groq');
      return { text: await withRetry(() => callGroq(env, opts, turns)), provider: 'groq' };
    } catch (e) {
      errors.push(`groq: ${String(e).slice(0, 120)}`);
    }
  }
  console.error('AI unavailable', errors.join(' | '));
  throw new AIUnavailable(errors.join(' | ') || 'no provider configured or daily cap reached');
}
