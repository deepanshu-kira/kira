import type { Env } from '../types.ts';
import { aiCache, getUsage, getSetting, setSetting } from '../db.ts';
import { istDateKey } from '../lib/time.ts';
import { redact } from '../security/filter.ts';
import { mergeTurns, type ChatMsg } from './turns.ts';
import { alertBoss, errorSummary, tellBoss } from '../alert.ts';

export interface GenOpts {
  system: string;
  messages: ChatMsg[];
  tier: 'fast' | 'reason';
  json?: boolean;
  maxTokens?: number;
  /** opt-in: reuse an identical short single-turn reply for 90s (saves free-tier tokens). Off by default. */
  cache?: boolean;
  /** v5.8: background work (WhatsApp summary, judge, chat summary). It may use at most 70% of a provider's daily cap, so chat always keeps 30%. */
  background?: boolean;
  /** v4.9: called with ALL the text received so far while Gemini is still writing (word-by-word answers). Only Gemini streams; others just return at the end. */
  onText?: (soFar: string) => void;
  /** called when text already passed to onText must be forgotten (the stream broke and the call starts again, maybe on another AI) */
  onReset?: () => void;
  /** v5.15.2: called when one AI failed and the SAME prompt is being handed to the next one. The chat stream turns it into a "switch" status event, so the phone knows the server is alive and still working (and does not give up after 10 s). */
  onSwitch?: (info: { failed: string; reason: string }) => void;
}
/** v5.15.2: a streamed chat reply (the phone is waiting, gives up after ~10 s) gets short per-AI time limits so the next AI has time to answer. Other calls (Telegram, background) keep the long ones. */
const STREAM_FIRST_WORD_MS = 4000, STREAM_CALL_MS = 8000, STREAM_PROVIDER_BUDGET_MS = 8000, LONG_CALL_MS = 25000;
export class AIUnavailable extends Error {}
class HttpError extends Error {
  status: number;
  /** v5.8: how long the provider itself asked us to wait (Retry-After header, Gemini "retryDelay", Groq "try again in 12.5s"). */
  retryMs?: number;
  constructor(status: number, msg: string, retryMs?: number) { super(msg); this.status = status; this.retryMs = retryMs; }
}

/** v5.8: the wait a provider asked for, in ms, or undefined. Reads the Retry-After header first, then the error text. */
export function retryAfterMs(res: Response | null, body: string): number | undefined {
  const h = res?.headers.get('retry-after');
  if (h && /^\d+(\.\d+)?$/.test(h.trim())) return Math.round(Number(h) * 1000);
  const g = /retryDelay"?\s*:\s*"(\d+(?:\.\d+)?)s"/i.exec(body);
  if (g) return Math.round(Number(g[1]) * 1000);
  const m = /try again in\s+(?:(\d+)m)?\s*(\d+(?:\.\d+)?)s/i.exec(body);
  if (m) return Math.round((Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000);
  return undefined;
}

/** v5.14: error classes. A provider that is simply misconfigured (retired model, wrong key, no billing) must be skipped for a long time instead of being retried on every message. */
export const DEAD_MODEL_RE = /deprecated|decommission|no longer (?:available|supported)|retired|model[^.]{0,40}(?:not found|does not exist|not supported|unavailable)|\b5028\b|\b5007\b|no such model/i;
export const BILLING_RE = /subscription|billing|payment|insufficient (?:credit|fund|balance|quota)|no_api_budget|credits? (?:exhausted|required)|plan does not include/i;
export const LOCATION_RE = /location is not supported|not available in your (?:country|region)|FAILED_PRECONDITION/i;
export const isDeadModel = (e: unknown): boolean => DEAD_MODEL_RE.test(String((e as { message?: unknown })?.message ?? e));

/**
 * v5.8: how long a provider is skipped after a failure. It used to be a flat 5 minutes for every 429, but most 429s are a PER-MINUTE limit that clears
 * in under 60 s, so one busy minute put every AI to sleep for 5 minutes ("koi AI jawab nahi de pa raha").
 * Now: a per-day quota -> 30 min; the provider's own Retry-After (+1 s, at most 10 min) when it gives one; any other 429 -> 60 s; timeout -> 45 s; 5xx -> 2 min.
 * v5.14: billing/subscription errors -> 6 h; wrong key (401/403) or a retired model -> 30 min; "location not supported" (depends on which Cloudflare city ran the request) -> 3 min;
 * a plain 400 (bad request for this one prompt) -> 20 s; any other failure (network, AI binding) -> 60 s, a retired model -> 30 min. Every failure sets a pause, so a dead AI is not re-tried on every message.
 */
export function cooldownMs(e: unknown): number {
  const msg = String((e as { message?: unknown })?.message ?? e);
  if (!(e instanceof HttpError)) return DEAD_MODEL_RE.test(msg) ? 30 * 60_000 : 60_000;
  if (e.status === 429 && /per ?day|daily|PerDay|RPD|TPD|requests per day|tokens per day/i.test(e.message)) return 30 * 60_000;
  if (BILLING_RE.test(e.message) && e.status >= 400 && e.status < 500 && e.status !== 429) return 6 * 3_600_000;
  if (e.retryMs !== undefined && (e.status === 429 || e.status === 413 || e.status >= 500)) return Math.min(10 * 60_000, Math.max(5_000, e.retryMs + 1_000));
  if (e.status === 429 || e.status === 413) return 60_000;
  if (e.status === 408) return 45_000;
  if (e.status === 401 || e.status === 402 || e.status === 403 || e.status === 404 || e.status === 410) return 30 * 60_000;
  if (e.status === 400) return LOCATION_RE.test(e.message) ? 3 * 60_000 : DEAD_MODEL_RE.test(e.message) ? 30 * 60_000 : 20_000;
  return 2 * 60_000;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reads a Gemini server-sent-event stream (alt=sse) and returns the whole text; every chunk is also passed to onText as it arrives. */
async function readGeminiStream(res: Response, o: GenOpts): Promise<string> {
  if (!res.body) throw new HttpError(502, 'gemini stream has no body');
  const rd = res.body.getReader(), dec = new TextDecoder();
  let buf = '', text = '', emitted = false;
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let at: number;
      while ((at = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, at); buf = buf.slice(at + 2);
        const line = block.split('\n').find((l) => l.startsWith('data:'));
        if (!line) continue;
        let j: any; try { j = JSON.parse(line.slice(5).trim()); } catch { continue; }
        const piece = (j?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? '').join('');
        if (piece) { text += piece; emitted = true; try { o.onText?.(text); } catch { /* a display problem never breaks the answer */ } }
      }
    }
  } catch (e) {
    if (emitted) o.onReset?.();
    throw e instanceof HttpError ? e : new HttpError(502, 'gemini stream broke: ' + String(e).slice(0, 80));
  }
  if (!text) throw new HttpError(502, 'empty gemini reply');
  return text;
}

/** Models that said "I do not know thinkingConfig" (HTTP 400): never sent it again in this isolate. */
const noThinking = new Set<string>();
/**
 * v5.6: Gemini "thinks" before it answers, which adds seconds to every chat reply, so KIRA keeps thinking as low as the model allows.
 * Gemini 3 and newer take a LEVEL (thinkingLevel; their default is "medium" on 3.8 Flash, slow enough to run into KIRA's time limits), older ones take a token budget.
 * Flash-Lite: "minimal" for quick replies. Every other 3.x model: "low" (3.8 Flash refuses "minimal"). GEMINI_THINKING=default leaves it alone.
 */
const usesThinkingLevel = (model: string): boolean => /^gemini-(?:[3-9]|\d{2,})/i.test(model);
function thinkingConfig(env: Env, model: string, o: GenOpts): Record<string, unknown> {
  if (String(env.GEMINI_THINKING ?? '').toLowerCase() === 'default' || noThinking.has(model)) return {};
  if (usesThinkingLevel(model)) return { thinkingConfig: { thinkingLevel: o.tier === 'fast' && /lite/i.test(model) ? 'minimal' : 'low' } };
  return { thinkingConfig: { thinkingBudget: o.tier === 'fast' ? 0 : 384 } };
}
/** Gemini 3+ cannot switch thinking fully off and thinking tokens count inside maxOutputTokens: a small cap would give an empty or cut reply. */
const GEMINI3_MIN_TOKENS = 800;

/** v5.15.1: a Gemini 400 "Request contains an invalid argument" does not say WHICH argument. New models reject some options (thinkingBudget, responseMimeType), so the call is repeated once without each of them before it counts as a failure. */
interface GeminiSkip { think?: boolean; json?: boolean }
async function callGemini(env: Env, model: string, o: GenOpts, turns: ChatMsg[], skip: GeminiSkip = {}): Promise<string> {
  const stream = !!o.onText;
  const think = skip.think ? {} : thinkingConfig(env, model, o);
  const sendJson = !!o.json && !skip.json;
  const system = o.json && skip.json ? `${o.system}\nReply with ONE valid JSON object only: no markdown fences, no text before or after it.` : o.system;
  // v5.14.7: streamed chat gets 5 s (was 9): the phone gives up after 10 s without a first word, so a 9 s wait left the next AI only 1 s and Boss got the offline "server busy" message.
  // Two clocks: the answer must START within a few seconds (a slow start means this AI is busy: move on to the next one), and the whole call has a hard end.
  const ac = new AbortController();
  const total = setTimeout(() => ac.abort(), stream ? STREAM_CALL_MS * 2 : LONG_CALL_MS);
  const first = setTimeout(() => ac.abort(), stream ? STREAM_FIRST_WORD_MS : 22000);
  try {
    let res: Response;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY! },
        signal: ac.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: turns.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
          generationConfig: {
            temperature: 0.6,
            maxOutputTokens: Math.max(o.maxTokens ?? 1024, usesThinkingLevel(model) ? GEMINI3_MIN_TOKENS : 0),
            ...(sendJson ? { responseMimeType: 'application/json' } : {}),
            ...think,
          },
        }),
      });
    } catch (e) {
      if (ac.signal.aborted) throw new HttpError(408, 'gemini timeout');
      throw e;
    }
    clearTimeout(first);
    if (!res.ok) {
      const full = await res.text(), body = full.slice(0, 200);
      if (res.status === 400 && !LOCATION_RE.test(full)) {
        if ('thinkingConfig' in think) { noThinking.add(model); clearTimeout(total); return callGemini(env, model, o, turns, { ...skip, think: true }); }
        if (sendJson) { clearTimeout(total); return callGemini(env, model, o, turns, { ...skip, json: true }); }
      }
      throw new HttpError(res.status, (/per ?day|PerDay|daily/i.test(full) ? 'PerDay ' : '') + body, retryAfterMs(res, full));
    }
    if (stream) {
      try { return await readGeminiStream(res, o); }
      catch (e) { if (ac.signal.aborted) throw new HttpError(408, 'gemini timeout'); throw e; }
    }
    const data = (await res.json()) as any;
    const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? '').join('');
    if (!text) throw new HttpError(502, 'empty gemini reply');
    return text;
  } finally { clearTimeout(total); clearTimeout(first); }
}

/**
 * Groq, NVIDIA and OpenRouter all speak the same "OpenAI chat completions" language, so ONE function calls all of them.
 * v5.14: `jsonMode: false` = do not send response_format (some hosts reject it); the prompt then asks for JSON only.
 * A Groq/gpt-oss "Failed to validate JSON" 400 (the model wrote something that is not strict JSON) is retried ONCE without response_format:
 * KIRA's own parser (parseModelJson) repairs almost-JSON, so this turns a failed message into a working one.
 */
async function callOpenAICompat(url: string, key: string | undefined, model: string, name: string, o: GenOpts, turns: ChatMsg[], extra: { headers?: Record<string, string>; jsonMode?: boolean; minTokens?: number } = {}): Promise<string> {
  const post = (withJson: boolean): Promise<Response> => fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, ...(extra.headers ?? {}) },
    signal: AbortSignal.timeout(o.onText ? STREAM_CALL_MS : LONG_CALL_MS),
    body: JSON.stringify({
      model,
      temperature: 0.6,
      // v5.15: free NVIDIA/OpenRouter models think before they answer; a small cap is eaten by the thinking and the reply comes back empty, so they get head-room (extra.minTokens)
      max_tokens: Math.max(o.maxTokens ?? 1024, extra.minTokens ?? 0),
      messages: [{ role: 'system', content: o.json && !withJson ? `${o.system}\nReply with ONE valid JSON object only: no markdown fences, no text before or after it.` : o.system }, ...turns],
      ...(o.json && withJson ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  const useJson = extra.jsonMode !== false;
  let res = await post(useJson);
  if (!res.ok && o.json && useJson && res.status === 400) {
    const body = await res.clone().text();
    if (/validate JSON|json_validate_failed|failed_generation|response_format/i.test(body)) res = await post(false);
  }
  if (!res.ok) { const full = await res.text(); throw new HttpError(res.status, (/per ?day|tokens per day|requests per day/i.test(full) ? 'PerDay ' : '') + full.slice(0, 200), retryAfterMs(res, full)); }
  const data = (await res.json()) as any;
  // v5.15: OpenRouter (and some hosts) report an upstream failure INSIDE a 200 answer: { error: { code, message } }. Give it the real status so the cooldown logic treats it right.
  if (data?.error && !data?.choices?.length) {
    const code = Number(data.error.code); const st = code >= 400 && code < 600 ? code : 502;
    throw new HttpError(st, String(data.error.message ?? JSON.stringify(data.error)).slice(0, 200));
  }
  const text = stripThink(data?.choices?.[0]?.message?.content);
  if (!text) throw new HttpError(502, `empty ${name} reply`);
  return text;
}
/** Some models (Qwen3, gpt-oss) may put their thinking inside <think>...</think>; the JSON answer parser must never see it. */
const stripThink = (t: unknown): string => (typeof t === 'string' ? t.replace(/<think>[\s\S]*?<\/think>/g, '').trim() : '');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
/** v5.15: Groq removed Llama 3.1 8B / 3.3 70B from its free plan on 16 Aug 2026; gpt-oss-20b is free and has its own rate-limit bucket. */
export const GROQ_SMALL_DEFAULT = 'openai/gpt-oss-20b';
/** v5.15.1: gpt-oss thinks before it answers; with a small max_tokens (the dashboard Test uses 20) all tokens go to thinking and the reply is empty. */
const GROQ_EXTRA = { minTokens: 800 };
/** v5.8: a small Groq model has its own rate-limit bucket: when the big one answers 429, the small one still can. */
const callGroq = async (env: Env, o: GenOpts, turns: ChatMsg[]) => {
  try { return await callOpenAICompat(GROQ_URL, env.GROQ_API_KEY, env.GROQ_MODEL, 'groq', o, turns, GROQ_EXTRA); }
  catch (e) {
    const small = (env as any).GROQ_MODEL_SMALL || GROQ_SMALL_DEFAULT;
    if (e instanceof HttpError && (e.status === 429 || e.status === 413 || e.status === 404 || e.status === 400 || e.status >= 500) && small !== env.GROQ_MODEL) return callOpenAICompat(GROQ_URL, env.GROQ_API_KEY, small, 'groq', o, turns, GROQ_EXTRA);
    throw e;
  }
};

/** v5.14: NVIDIA NIM (build.nvidia.com): free API key (no card), ~40 requests/minute, OpenAI-compatible. Several models are tried in order. v5.15: list re-checked Dec 2026. */
const NVIDIA_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
export const NVIDIA_DEFAULT_MODELS = ['nvidia/nemotron-3.5-lightning-30b-a3b', 'nvidia/nemotron-3.5-super-vl-120b-a12b', 'google/gemma-4-31b-it', 'nvidia/nemotron-3-ultra-550b-a55b'];
/** v5.22.1: NVIDIA switched these off (HTTP 410): dropped even if NVIDIA_MODEL still lists them. */
const NVIDIA_RETIRED = /^(?:meta\/llama-3\.3-70b-instruct|openai\/gpt-oss-120b)$/i;
/** v5.14: OpenRouter: one key, many open models. Only ":free" models, so it can never cost money. Free plan: ~20 requests/minute, ~50/day, no card.
 * v5.15: OpenRouter replaced its whole free roster (gpt-oss-120b:free and llama-3.3-70b:free are PAID now). Models from different vendors on purpose (the two Gemma 4 free models are often refused by Google at the same time); `openrouter/free` picks any free model that is up. */
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const OPENROUTER_DEFAULT_MODELS = ['z-ai/glm-5.3:free', 'nvidia/nemotron-3.5-lightning:free', 'google/gemma-4-31b-it:free', 'openrouter/free'];
/** Names of models that are paid now: dropped even if an old CF/OPENROUTER setting still lists them. */
const OPENROUTER_RETIRED = /^(?:openai\/gpt-oss-120b|meta-llama\/llama-3\.3-70b-instruct):free$/i;
/** v5.14: Workers AI models change often (Qwen3-30B was switched off on 2026-11-20). Several are tried in order; a retired one is skipped for 6 hours. */
export const CF_DEFAULT_MODELS = ['@cf/google/gemma-4-26b-a4b-it', '@cf/zai-org/glm-4.7-flash', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/openai/gpt-oss-20b'];
const CF_RETIRED = /qwen3-30b-a3b-fp8/i;

/** "a, b, c" or one name -> list. Empty/unset -> the defaults. Names matching `drop` are removed. */
export function modelList(raw: string | undefined, defaults: readonly string[], drop?: RegExp): string[] {
  const l = String(raw ?? '').split(',').map((x) => x.trim()).filter((x) => x && !(drop && drop.test(x)));
  return l.length ? l : [...defaults];
}
const nvidiaModels = (env: Env) => modelList(env.NVIDIA_MODEL, NVIDIA_DEFAULT_MODELS, NVIDIA_RETIRED);
const openrouterModels = (env: Env) => modelList(env.OPENROUTER_MODEL, OPENROUTER_DEFAULT_MODELS, OPENROUTER_RETIRED);
export const cfModels = (env: Env) => modelList(env.CF_CHAT_MODEL, CF_DEFAULT_MODELS, CF_RETIRED);

const callNvidia = (env: Env, model: string, o: GenOpts, turns: ChatMsg[]) => callOpenAICompat(NVIDIA_URL, env.NVIDIA_API_KEY, model, 'nvidia', o, turns, { jsonMode: false, minTokens: 1200 });
const callOpenRouter = (env: Env, model: string, o: GenOpts, turns: ChatMsg[]) => callOpenAICompat(OPENROUTER_URL, env.OPENROUTER_API_KEY, model, 'openrouter', o, turns, { jsonMode: false, minTokens: 1200, headers: { 'HTTP-Referer': String(env.PUBLIC_URL ?? 'https://kira.workers.dev'), 'X-Title': 'KIRA' } });

async function callCloudflare(env: Env, model: string, o: GenOpts, turns: ChatMsg[]): Promise<string> {
  const ai = env.AI as unknown as { run?: (model: string, input: unknown) => Promise<any> } | undefined;
  if (!ai || typeof ai.run !== 'function') throw new HttpError(503, 'cloudflare ai binding missing');
  let out: any;
  try {
    // v5.15.2: the Workers AI binding has no timeout of its own: a stuck model held the whole chat until the phone gave up. Now it is cut after STREAM_CALL_MS (chat) / 25 s.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new HttpError(408, 'cloudflare timeout')), o.onText ? STREAM_CALL_MS : LONG_CALL_MS); });
    try {
      out = await Promise.race([ai.run(model, {
        messages: [{ role: 'system', content: o.system }, ...turns],
        max_tokens: o.maxTokens ?? 1024,
        temperature: 0.6,
      }), limit]);
    } finally { clearTimeout(timer as any); }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    // The AI binding throws plain Errors. Give them an HTTP-like class so the cooldown logic treats them correctly.
    const msg = String((e as { message?: unknown })?.message ?? e).slice(0, 200);
    if (DEAD_MODEL_RE.test(msg)) throw new HttpError(410, msg);
    if (/neurons|daily free allocation|quota/i.test(msg)) throw new HttpError(429, 'PerDay ' + msg);
    if (/\b429\b|rate limit|too many|capacity|overloaded/i.test(msg)) throw new HttpError(429, msg);
    throw new HttpError(502, msg);
  }
  // Older Workers AI models answer { response }; newer ones (Gemma 4, GLM, gpt-oss) answer in the OpenAI shape { choices[0].message.content }.
  const raw = typeof out === 'string' ? out : out?.response ?? out?.result?.response ?? out?.choices?.[0]?.message?.content;
  const text = stripThink(raw);
  if (!text) throw new HttpError(502, 'empty cloudflare reply'); // e.g. a thinking model spent all tokens on thinking: the next model answers
  return text;
}

/** Retry a 5xx once, quickly. A 429 (limit) or a timeout is NOT retried: waiting does not help, the next AI answers sooner. */
async function withRetry<T>(fn: () => Promise<T>, retry = true): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    // v5.15.2: no retry for a streamed chat reply: the 250 ms + a second full wait is exactly the time the NEXT AI needs. A 5xx goes straight to the next AI.
    if (e instanceof HttpError && e.status >= 500 && (retry || /stream broke/.test(e.message))) { // a stream that broke half way is a network blip, not an overloaded AI: that one is still retried
      await sleep(250);
      return await fn();
    }
    throw e;
  }
}

// ---- Provider registry, order, on/off and health (all editable from the dashboard "AI" tab) ----
// v5.8: Qwen3-30B-A3B costs ~6x fewer Workers AI "neurons" per call than Llama 3.3 70B, so the free 10,000 neurons/day last for ~270 calls instead of ~45.
export const CF_DEFAULT_MODEL = CF_DEFAULT_MODELS[0];
/** Default failover order for a NEW install: Gemini, Cloudflare, Groq, NVIDIA, OpenRouter. v5.15: Cerebras (card needed since July 2026) and Mistral (subscription needed since Nov 2026) were removed: only AIs that work with a plain free account stay. A saved order (AI engines tab) always wins; names not in it are added at the end. */
export const PROVIDER_NAMES = ['gemini', 'cloudflare', 'groq', 'nvidia', 'openrouter'] as const;
export type ProviderName = (typeof PROVIDER_NAMES)[number];
// v5.8: the pause after a failure comes from cooldownMs() (60 s for a normal 429, the provider's Retry-After when given), no longer a flat 5 minutes

interface ProviderState { lastOk?: number; lastErr?: string; lastErrAt?: number; cooldownUntil?: number; lastModel?: string; fails?: number }
type StateMap = Partial<Record<ProviderName, ProviderState>>;

const hasKey = (env: Env, n: ProviderName): boolean =>
  n === 'gemini' ? !!env.GEMINI_API_KEY : n === 'groq' ? !!env.GROQ_API_KEY : n === 'nvidia' ? !!env.NVIDIA_API_KEY : n === 'openrouter' ? !!env.OPENROUTER_API_KEY : !!(env.AI && typeof (env.AI as any).run === 'function');
const capOf = (env: Env, n: ProviderName): number =>
  n === 'gemini' ? Number(env.AI_DAILY_CAP || 800) : n === 'groq' ? Number(env.GROQ_DAILY_CAP || 800) : n === 'nvidia' ? Number(env.NVIDIA_DAILY_CAP || 300) : n === 'openrouter' ? Number(env.OPENROUTER_DAILY_CAP || 45) : Number(env.CF_DAILY_CAP || 200);

const parseOrder = (raw: string | null): ProviderName[] => {
  const saved = (raw ?? '').split(',').map((x) => x.trim()).filter((x): x is ProviderName => (PROVIDER_NAMES as readonly string[]).includes(x));
  const uniq = [...new Set(saved)];
  const missing = PROVIDER_NAMES.filter((n) => !uniq.includes(n));
  // names not in an older saved order go at the end; names that are gone (cerebras, mistral) were already dropped above
  return [...uniq, ...missing];
};
const parseOff = (raw: string | null): Set<string> => new Set((raw ?? '').split(',').map((x) => x.trim()).filter(Boolean));
const parseState = (raw: string | null): StateMap => { try { return JSON.parse(raw ?? '{}') as StateMap; } catch { return {}; } };

export async function getOrder(env: Env): Promise<ProviderName[]> { return parseOrder(await getSetting(env, 'ai_order')); }
async function getOff(env: Env): Promise<Set<string>> { return parseOff(await getSetting(env, 'ai_off')); }
async function getState(env: Env): Promise<StateMap> { return parseState(await getSetting(env, 'ai_state')); }

/** Everything the failover chain needs to decide, in TWO parallel queries instead of ~10 one after another (v5.6). Cached 6 s per isolate; any AI setting or usage write drops it. */
interface AiCtx { at: number; day: string; order: ProviderName[]; off: Set<string>; state: StateMap; usage: Record<string, number> }
const AI_CTX_TTL_MS = 6000;
async function loadAiCtx(env: Env): Promise<AiCtx> {
  const day = istDateKey();
  const hit = aiCache.get(env.DB as object) as AiCtx | undefined;
  if (hit && hit.day === day && Date.now() - hit.at < AI_CTX_TTL_MS) return hit;
  const [st, us] = await Promise.all([
    env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('ai_order','ai_off','ai_state')").all<{ key: string; value: string }>(),
    env.DB.prepare('SELECT provider,calls FROM ai_usage WHERE day=?').bind(day).all<{ provider: string; calls: number }>(),
  ]);
  const kv = new Map(st.results.map((r) => [r.key, r.value]));
  const usage: Record<string, number> = {};
  for (const r of us.results) usage[r.provider] = Number(r.calls);
  const c: AiCtx = { at: Date.now(), day, order: parseOrder(kv.get('ai_order') ?? null), off: parseOff(kv.get('ai_off') ?? null), state: parseState(kv.get('ai_state') ?? null), usage };
  aiCache.set(env.DB as object, c);
  return c;
}
/** Count one call: in the cache at once, in D1 without making the answer wait for it. */
function countCall(env: Env, c: AiCtx, n: string): Promise<unknown> {
  c.usage[n] = (c.usage[n] ?? 0) + 1;
  return env.DB.prepare('INSERT INTO ai_usage(day,provider,calls) VALUES(?,?,1) ON CONFLICT(day,provider) DO UPDATE SET calls=calls+1').bind(c.day, n).run().catch(() => undefined);
}
/** Saves the provider's health. A plain success that changes nothing important is written at most once a minute (it used to cost 2 D1 round trips on EVERY call). */
async function patchState(env: Env, n: ProviderName, p: ProviderState, c?: AiCtx): Promise<void> {
  try {
    const all = c ? c.state : await getState(env);
    const cur = all[n] ?? {};
    const plainOk = c && p.lastOk && !p.lastErr && (p.fails ?? 0) === 0 && !(cur.fails) && !(cur.cooldownUntil) && cur.lastModel === p.lastModel && p.lastOk - (cur.lastOk ?? 0) < 60_000;
    all[n] = { ...cur, ...p };
    if (plainOk) return;
    if (c) await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind('ai_state', JSON.stringify(all)).run(); // the cache was updated in place above, so it stays valid
    else await setSetting(env, 'ai_state', JSON.stringify(all));
  } catch { /* status is best effort, never break an AI call */ }
}

export async function setOrder(env: Env, order: string[]): Promise<ProviderName[]> {
  const clean = order.filter((x): x is ProviderName => (PROVIDER_NAMES as readonly string[]).includes(x));
  const uq = [...new Set(clean)]; const miss = PROVIDER_NAMES.filter((n) => !uq.includes(n));
  const full = [...uq, ...miss];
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


/** A Gemini model that just failed (limit, timeout, server error, unknown) is skipped for a while, so the next message does not wait for it again. Per isolate. */
const modelCool = new Map<string, number>();
const MODEL_COOL_MS = 3 * 60_000;

/** One provider = a list of attempts (Gemini tries its reason model, then its fast model). Returns text + the model label. */
async function runProvider(env: Env, n: ProviderName, o: GenOpts, turns: ChatMsg[], c?: AiCtx): Promise<{ text: string; label: string }> {
  const count = () => (c ? countCall(env, c, n) : env.DB.prepare('INSERT INTO ai_usage(day,provider,calls) VALUES(?,?,1) ON CONFLICT(day,provider) DO UPDATE SET calls=calls+1').bind(istDateKey(), n).run().catch(() => undefined));
  if (n === 'gemini') {
    // v5.15: MODEL_FAST_ALT (optional) is a spare fast model tried last, so the day Google switches one model off KIRA moves to the next without any change
    const all = [...new Set([...(o.tier === 'reason' ? [env.MODEL_REASON, env.MODEL_FAST] : [env.MODEL_FAST]), ...(env.MODEL_FAST_ALT ? [env.MODEL_FAST_ALT] : [])])];
    const now = Date.now();
    const ready = all.filter((m) => (modelCool.get(m) ?? 0) <= now);
    const models = ready.length ? ready : all;
    let last: unknown = new Error('no gemini model');
    let slow = false; // a streamed model gave no first word in time: only a Flash-Lite model is still worth a try
    for (const model of models) {
      if (slow && !/lite/i.test(model)) continue;
      const counted = count();
      try {
        const text = await withRetry(() => callGemini(env, model, o, turns), !o.onText);
        await counted;
        modelCool.delete(model);
        return { text, label: `gemini:${model}` };
      } catch (e) {
        last = e;
        console.warn(`ai gemini:${model} failed:`, String((e as { message?: unknown })?.message ?? e).slice(0, 160)); // visible in `wrangler tail`
        if (e instanceof HttpError && (e.status === 404 || e.status === 429 || e.status === 408 || e.status >= 500 || (e.status === 400 && LOCATION_RE.test(e.message)))) modelCool.set(model, Date.now() + (e.status === 404 ? 30 * 60_000 : Math.min(MODEL_COOL_MS, cooldownMs(e))));
        // v5.15.2: a streamed chat reply must not burn the phone's waiting time on Gemini. A 5xx means Google is in trouble: hand over to the next AI now.
        // v5.22.1: a timeout usually means THIS model is slow (the big Flash often is while Flash-Lite answers quickly): try ONE Flash-Lite model, then hand over.
        // (A 429/404 is instant, so the other models are still tried.)
        if (o.onText && e instanceof HttpError && (e.status === 408 || e.status >= 500)) {
          if (e.status >= 500 || slow || !models.slice(models.indexOf(model) + 1).some((m) => /lite/i.test(m))) break;
          slow = true;
          try { o.onSwitch?.({ failed: 'gemini', reason: `${model} slow` }); } catch { /* a display problem never breaks the answer */ }
        }
      }
    }
    throw last;
  }
  // Groq: one call, with its own big/small model fallback inside callGroq.
  if (n === 'groq') {
    const counted = count();
    const text = await withRetry(() => callGroq(env, o, turns), !o.onText);
    await counted;
    return { text, label: n };
  }
  // v5.14: providers with a LIST of models (Cloudflare, NVIDIA, OpenRouter): each model is tried in turn; a retired or limited one is skipped for a while.
  const models = n === 'cloudflare' ? cfModels(env) : n === 'nvidia' ? nvidiaModels(env) : openrouterModels(env);
  const call = (model: string) => n === 'cloudflare' ? callCloudflare(env, model, o, turns) : n === 'nvidia' ? callNvidia(env, model, o, turns) : callOpenRouter(env, model, o, turns);
  const r = await tryModels(n, models, call, count, o);
  return { text: r.text, label: `${n}:${r.model}` };
}

/** Tries each model of ONE provider in order. A failed model is paused (retired: 6 h, limit/timeout/5xx: up to 3 min, bad request: not paused). Per isolate. */
async function tryModels(n: ProviderName, models: string[], call: (model: string) => Promise<string>, count: () => Promise<unknown>, o?: GenOpts): Promise<{ text: string; model: string }> {
  const now = Date.now(), began = now;
  const ready = models.filter((m) => (modelCool.get(`${n}:${m}`) ?? 0) <= now);
  const list = ready.length ? ready : models;
  let last: unknown = new Error(`no ${n} model`);
  for (const model of list) {
    // v5.15.2: a streamed chat reply gives ONE provider at most STREAM_PROVIDER_BUDGET_MS in total (3 NVIDIA models x 8 s would be 24 s); after that the next provider gets the prompt.
    if (o?.onText && model !== list[0] && Date.now() - began >= STREAM_PROVIDER_BUDGET_MS) break;
    const counted = count();
    try {
      const text = await withRetry(() => call(model), !o?.onText);
      await counted;
      modelCool.delete(`${n}:${model}`);
      return { text, model };
    } catch (e) {
      last = e;
      console.warn(`ai ${n}:${model} failed:`, String((e as { message?: unknown })?.message ?? e).slice(0, 160)); // visible in `wrangler tail`
      const pause = isDeadModel(e) || (e instanceof HttpError && (e.status === 404 || e.status === 410)) ? 6 * 3_600_000
        : e instanceof HttpError && (e.status === 429 || e.status === 408 || e.status === 413 || e.status >= 500) ? Math.min(MODEL_COOL_MS, cooldownMs(e)) : 0;
      if (pause) modelCool.set(`${n}:${model}`, Date.now() + pause);
    }
  }
  throw last;
}

/**
 * Failover chain. The whole prompt (system + history + tool results) is handed to the next AI whenever the current one
 * is over its daily cap, rate-limited, down, or in cooldown. Default order: Gemini -> Groq -> Cloudflare Workers AI.
 */
/** Tiny per-isolate cache for identical short, single-turn prompts, only when the caller passes cache: true. The key covers the FULL system prompt and every message, so a hit is always the same question in the same context. */
const replyCache = new Map<string, { text: string; provider: string; at: number }>();
const CACHE_TTL_MS = 5 * 60_000, CACHE_MAX = 40;
function cacheKey(o: GenOpts): string {
  if (!o.cache) return '';
  const total = o.messages.reduce((n, m) => n + m.content.length, 0);
  if (o.messages.length > 1 || total > 180) return '';
  // The key is the whole string (max 40 entries, 90 s), so two different prompts can never share a cached answer.
  return `${o.tier}|${o.json ? 1 : 0}|${o.maxTokens ?? ''}|${o.system}|${o.messages[0]?.content ?? ''}`;
}

export async function generate(env: Env, o: GenOpts): Promise<{ text: string; provider: string }> {
  const ck = cacheKey(o);
  if (ck) {
    const hit = replyCache.get(ck);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return { text: hit.text, provider: `${hit.provider}+cache` };
  }
  const r = await generateUncached(env, o);
  if (ck && r.text) {
    replyCache.set(ck, { ...r, at: Date.now() });
    if (replyCache.size > CACHE_MAX) { const first = replyCache.keys().next().value; if (first) replyCache.delete(first); }
  }
  return r;
}

/** v5.14: true in this isolate after a "no AI can answer" alert; the first success afterwards (if D1 agrees) says "wapas theek". */
let aiDownAlerted = false;

/** Plain-Hinglish reason for the Telegram alert: what is wrong with ONE AI and what Boss can do. `hard` = needs Boss (key, billing, retired model), not just a busy minute. */
export function describeFailure(n: ProviderName, e: unknown): { hard: boolean; text: string } {
  const msg = String((e as { message?: unknown })?.message ?? e).replace(/\s+/g, ' ').slice(0, 140);
  const label = LABELS[n];
  const st = e instanceof HttpError ? e.status : 0;
  const secret = n === 'gemini' ? 'GEMINI_API_KEY' : n === 'groq' ? 'GROQ_API_KEY' : n === 'nvidia' ? 'NVIDIA_API_KEY' : 'OPENROUTER_API_KEY';
  if (e instanceof HttpError && BILLING_RE.test(e.message) && st >= 400 && st < 500 && st !== 429) return { hard: true, text: `${label}: billing/subscription chahiye (free plan nahi chal raha). AI engines tab mein "Band karo" kar do ya key hata do.\n  (${msg})` };
  if (st === 401 || st === 403) return { hard: true, text: `${label}: key galat/expire hai ya permission nahi. Nayi key: npx wrangler secret put ${secret}\n  (${msg})` };
  if (isDeadModel(e) || st === 404 || st === 410) return { hard: true, text: `${label}: model band ho gaya ya naam badal gaya. ${n === 'cloudflare' ? 'wrangler.jsonc mein CF_CHAT_MODEL badlo (ya khali chhodo).' : 'Model ka naam badlo.'}\n  (${msg})` };
  return { hard: false, text: `${label}: ${msg}` };
}

async function generateUncached(env: Env, o: GenOpts): Promise<{ text: string; provider: string }> {
  const turns = mergeTurns(o.messages.map((m) => ({ role: m.role, content: redact(m.content) })));
  const system = redact(o.system);
  const opts = { ...o, system };
  const errors: string[] = [];
  const alerts: Promise<unknown>[] = []; // sent in the background of this call; we wait for them (briefly) before returning
  const c = await loadAiCtx(env);
  const { order, off, state } = c;
  const now = Date.now();
  const firstOn = order.find((x) => !off.has(x) && hasKey(env, x));
  const tried = new Set<ProviderName>(); // an AI that already failed in THIS call is not asked again in pass 2

  // pass 1 skips providers that are cooling down; pass 2 (last resort) tries them anyway
  for (const pass of [1, 2]) {
    for (const n of order) {
      if (off.has(n) || !hasKey(env, n)) continue;
      const cooling = (state[n]?.cooldownUntil ?? 0) > now;
      if (pass === 1 && cooling) { errors.push(`${n}: cooldown (${(state[n]?.lastErr ?? '').slice(0, 70)})`); continue; }
      if (pass === 2 && (!cooling || tried.has(n))) continue;
      if ((c.usage[n] ?? 0) >= capOf(env, n)) { if (pass === 1) errors.push(`${n}: daily cap`); continue; }
      if (opts.background && (c.usage[n] ?? 0) >= capOf(env, n) * 0.7) { if (pass === 1) errors.push(`${n}: background share used`); continue; }
      tried.add(n);
      try {
        const r = await runProvider(env, n, opts, turns, c);
        await patchState(env, n, { lastOk: Date.now(), lastModel: r.label, fails: 0, cooldownUntil: 0 }, c);
        if (aiDownAlerted) {
          aiDownAlerted = false;
          alerts.push((async () => { if ((await getSetting(env, 'alert_ai_down_open')) === '1') { await setSetting(env, 'alert_ai_down_open', '0'); await tellBoss(env, `AI wapas chal gaya (${r.label}). Ab sab theek hai, Boss.`); } })().catch(() => undefined));
        }
        await settle(alerts);
        return { text: r.text, provider: r.label };
      } catch (e) {
        const msg = String(e).slice(0, 160);
        errors.push(`${n}: ${msg}`);
        const fails = (state[n]?.fails ?? 0) + 1;
        // v5.14: EVERY failure pauses that AI (class-based length, see cooldownMs), so a dead AI is not asked again on every message
        await patchState(env, n, { lastErr: msg, lastErrAt: Date.now(), fails, cooldownUntil: Date.now() + cooldownMs(e) }, c);
        const why = describeFailure(n, e);
        try { opts.onSwitch?.({ failed: n, reason: why.text.slice(0, 120) }); } catch { /* a display problem never breaks the answer */ }
        // a misconfigured AI (wrong key, no billing, retired model) is reported at once, once every 6 hours; the main AI failing 3 times in a row every 3 hours
        if (why.hard) alerts.push(alertBoss(env, `prov_${n}`, why.text, { everyMs: 6 * 3_600_000 }));
        else if (n === firstOn && fails >= 3) alerts.push(alertBoss(env, `degraded_${n}`, `${LABELS[n]} baar-baar fail ho raha hai (${fails} baar). KIRA backup AI se chal rahi hai.\n${why.text}`, { everyMs: 3 * 3_600_000 }));
      }
    }
  }
  console.error('AI unavailable', errors.join(' | '));
  // v5.14: nothing could answer -> tell Boss on Telegram right now (same problem: once every 30 minutes)
  aiDownAlerted = true;
  alerts.push(alertBoss(env, 'ai_down', `Koi bhi AI jawab nahi de pa raha. Boss ko "AI busy" dikh raha hai.\n${errorSummary(errors)}\nDekho: KIRA app > AI engines (Test button).`).then(() => setSetting(env, 'alert_ai_down_open', '1')).catch(() => undefined));
  await settle(alerts);
  throw new AIUnavailable(errors.join(' | ') || 'no provider configured or daily cap reached');
}

/** Waits for the alerts of this call, but never longer than 4 seconds. */
async function settle(alerts: Promise<unknown>[]): Promise<void> {
  if (!alerts.length) return;
  await Promise.race([Promise.allSettled(alerts), new Promise((r) => setTimeout(r, 4_000))]);
}

/** Share (0..1) of today's free quota already used on the AI that would answer next (first enabled, configured one). 1 when none can answer. Drives the auto-downshift in the agent. */
export async function quotaPressure(env: Env): Promise<number> {
  const c = await loadAiCtx(env);
  for (const n of c.order) {
    if (c.off.has(n) || !hasKey(env, n)) continue;
    return Math.min(1, (c.usage[n] ?? 0) / Math.max(1, capOf(env, n)));
  }
  return 1;
}

export interface AIInfo {
  name: ProviderName; label: string; configured: boolean; enabled: boolean; position: number;
  used: number; cap: number; model: string; status: 'ok' | 'cooldown' | 'off' | 'no-key' | 'capped';
  lastOk: number | null; lastErr: string | null; lastErrAt: number | null; cooldownUntil: number | null;
}
const LABELS: Record<ProviderName, string> = { gemini: 'Google Gemini', groq: 'Groq', cloudflare: 'Cloudflare Workers AI', nvidia: 'NVIDIA NIM', openrouter: 'OpenRouter (free models)' };

/** What the dashboard "AI" tab shows: every AI KIRA knows, in failover order, with today's use and health. */
export async function aiStatus(env: Env): Promise<AIInfo[]> {
  const order = await getOrder(env), off = await getOff(env), state = await getState(env), now = Date.now();
  const out: AIInfo[] = [];
  for (const [i, n] of order.entries()) {
    const used = await getUsage(env, n), cap = capOf(env, n), st = state[n] ?? {}, configured = hasKey(env, n), enabled = !off.has(n);
    const cooling = (st.cooldownUntil ?? 0) > now;
    out.push({
      name: n, label: LABELS[n], configured, enabled, position: i + 1, used, cap,
      model: n === 'gemini' ? `${env.MODEL_REASON} / ${env.MODEL_FAST}` : n === 'groq' ? String(env.GROQ_MODEL) : n === 'nvidia' ? nvidiaModels(env).join(' / ') : n === 'openrouter' ? openrouterModels(env).join(' / ') : cfModels(env).join(' / '),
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

// ---- v5.7: clear "which AI is stopped and until when" message ----
export interface AIProblem { name: ProviderName; label: string; kind: 'capped' | 'cooldown' | 'off'; text: string }
/** One human sentence for every AI that cannot answer right now. `down` = no AI at all can answer (dashboard banner + a clear chat message). */
export async function aiProblems(env: Env): Promise<{ down: boolean; problems: AIProblem[] }> {
  const c = await loadAiCtx(env), now = Date.now();
  const problems: AIProblem[] = [];
  let usable = 0;
  for (const n of c.order) {
    if (!hasKey(env, n)) continue;
    const label = LABELS[n], used = c.usage[n] ?? 0, cap = capOf(env, n), st = c.state[n] ?? {};
    if (c.off.has(n)) { problems.push({ name: n, label, kind: 'off', text: `${label}: aapne band kiya hua hai (AI engines tab se chalu kar sakte ho).` }); continue; }
    if (used >= cap) { problems.push({ name: n, label, kind: 'capped', text: `${label}: aaj ki limit poori (${used}/${cap}). Kal subah 12 baje (IST) se dobara chalega.` }); continue; }
    if ((st.cooldownUntil ?? 0) > now) {
      const mins = Math.max(1, Math.ceil(((st.cooldownUntil ?? 0) - now) / 60_000));
      const why = /429|quota|rate/i.test(st.lastErr ?? '') ? 'provider ki limit' : /timeout|408/i.test(st.lastErr ?? '') ? 'jawab dene mein der' : 'koi dikkat';
      problems.push({ name: n, label, kind: 'cooldown', text: `${label}: abhi ruka hua (${why}), lagbhag ${mins} minute mein khud dobara koshish hogi.` });
      continue;
    }
    usable++;
  }
  return { down: usable === 0, problems };
}

/** The sentence shown in chat when no AI could answer: names each AI and when it is back. Falls back to the generic text if the lookup fails. */
export async function aiDownMessage(env: Env): Promise<string> {
  const tail = 'Seedhe kaam phir bhi chalenge, jaise: "kharcha 200 chai", "mere tasks dikhao", "mera portfolio dikhao", "kitne baje hain".';
  try {
    const { problems } = await aiProblems(env);
    if (!problems.length) return `Boss, abhi AI se connection nahi ban paya (network ya provider ki dikkat). Thodi der baad dobara bolna. ${tail}`;
    return `Boss, abhi koi AI jawab nahi de pa raha:\n${problems.map((p) => `• ${p.text}`).join('\n')}\n${tail}`;
  } catch { return `Boss, abhi AI se connection nahi ban raha ya aaj ki free limit khatam hai. ${tail}`; }
}
