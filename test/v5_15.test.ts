import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv } from './helpers.ts';
import { generate, getOrder, setOrder, aiStatus, PROVIDER_NAMES, NVIDIA_DEFAULT_MODELS, OPENROUTER_DEFAULT_MODELS, GROQ_SMALL_DEFAULT } from '../src/ai/provider.ts';
import { setSetting } from '../src/db.ts';

const realFetch = globalThis.fetch;
const o = { system: 's', messages: [{ role: 'user' as const, content: 'hi' }], tier: 'fast' as const };

test('v5.15: Cerebras and Mistral are gone (they need a card / subscription now)', async () => {
  assert.ok(!(PROVIDER_NAMES as readonly string[]).includes('cerebras'));
  assert.ok(!(PROVIDER_NAMES as readonly string[]).includes('mistral'));
  const { D1 } = makeDb(); const env = makeEnv(D1, { NVIDIA_API_KEY: 'n' });
  // an OLD saved order that still names them must not break anything
  await setSetting(env, 'ai_order', 'gemini,cerebras,cloudflare,groq,nvidia,openrouter,mistral');
  assert.deepEqual(await getOrder(env), ['gemini', 'cloudflare', 'groq', 'nvidia', 'openrouter']);
  assert.deepEqual(await setOrder(env, ['openrouter', 'mistral', 'gemini']), ['openrouter', 'gemini', 'cloudflare', 'groq', 'nvidia']);
  const names = (await aiStatus(env)).map((x) => x.name);
  assert.ok(!names.includes('cerebras' as never) && !names.includes('mistral' as never));
});

test('v5.15: default model lists only hold models that are free today', () => {
  assert.ok(!OPENROUTER_DEFAULT_MODELS.some((m) => /gpt-oss-120b:free|llama-3\.3-70b-instruct:free/.test(m)), 'those two are paid on OpenRouter now');
  assert.ok(OPENROUTER_DEFAULT_MODELS.every((m) => m.endsWith(':free') || m === 'openrouter/free'), 'OpenRouter: only free models, so it can never cost money');
  assert.ok(NVIDIA_DEFAULT_MODELS.length >= 2);
  assert.equal(GROQ_SMALL_DEFAULT, 'openai/gpt-oss-20b');
});

test('v5.15: an old OPENROUTER_MODEL setting that names a model which is paid now is dropped', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { OPENROUTER_API_KEY: 'r', OPENROUTER_MODEL: 'openai/gpt-oss-120b:free, openrouter/free' } as any);
  const ran: string[] = [];
  globalThis.fetch = (async (_u: any, init: any) => { ran.push(JSON.parse(init.body).model); return new Response(JSON.stringify({ choices: [{ message: { content: 'OR' } }] })); }) as typeof fetch;
  try {
    await setOrder(env, ['openrouter']);
    const r = await generate(env, o);
    assert.equal(r.provider, 'openrouter:openrouter/free');
    assert.deepEqual(ran, ['openrouter/free']);
  } finally { globalThis.fetch = realFetch; }
});

test('v5.15: OpenRouter error inside a 200 answer moves on to the next model (and the busy one is paused)', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { OPENROUTER_API_KEY: 'r', OPENROUTER_MODEL: 'busy:free, good:free' } as any);
  await setOrder(env, ['openrouter']);
  const ran: string[] = [];
  globalThis.fetch = (async (_u: any, init: any) => {
    const b = JSON.parse(init.body); ran.push(b.model);
    if (b.model === 'busy:free') return new Response(JSON.stringify({ error: { code: 429, message: 'Provider returned error: temporarily rate-limited upstream' } }), { status: 200 });
    return new Response(JSON.stringify({ choices: [{ message: { content: 'fine' } }] }));
  }) as typeof fetch;
  try {
    const r = await generate(env, o);
    assert.equal(r.provider, 'openrouter:good:free'); assert.equal(r.text, 'fine');
    ran.length = 0; await generate(env, o);
    assert.deepEqual(ran, ['good:free'], 'the busy model is skipped for a while');
  } finally { globalThis.fetch = realFetch; }
});

test('v5.15: thinking models (NVIDIA / OpenRouter) (and Groq gpt-oss) get head-room in max_tokens', async () => {
  const seen: Record<string, number> = {};
  globalThis.fetch = (async (u: any, init: any) => {
    const b = JSON.parse(init.body); seen[String(u).includes('nvidia') ? 'nvidia' : String(u).includes('openrouter') ? 'openrouter' : 'groq'] = b.max_tokens;
    return new Response(JSON.stringify({ choices: [{ message: { content: 'x' } }] }));
  }) as typeof fetch;
  try {
    for (const [n, key] of [['nvidia', 'NVIDIA_API_KEY'], ['openrouter', 'OPENROUTER_API_KEY'], ['groq', 'GROQ_API_KEY']] as const) {
      const { D1 } = makeDb(); const env = makeEnv(D1, { [key]: 'k' } as any);
      await setOrder(env, [n]);
      await generate(env, { ...o, maxTokens: 300 });
    }
  } finally { globalThis.fetch = realFetch; }
  assert.ok(seen.nvidia >= 1200 && seen.openrouter >= 1200, JSON.stringify(seen));
  assert.ok(seen.groq >= 800, JSON.stringify(seen));
});

test('v5.15: Gemini spare model (MODEL_FAST_ALT) answers when the main fast model is switched off (404)', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g', MODEL_FAST: 'old-fast', MODEL_REASON: 'reason-x', MODEL_FAST_ALT: 'new-fast' } as any);
  const ran: string[] = [];
  globalThis.fetch = (async (u: any) => {
    const m = /models\/([^:]+):/.exec(String(u))![1]; ran.push(m);
    return m === 'new-fast' ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })) : new Response('not found', { status: 404 });
  }) as typeof fetch;
  try {
    const r = await generate(env, o);
    assert.equal(r.provider, 'gemini:new-fast');
    assert.deepEqual(ran, ['old-fast', 'new-fast']);
  } finally { globalThis.fetch = realFetch; }
});

test('v5.15: Groq big model gone/limited -> the small gpt-oss-20b answers (Llama 3.1 8B is not on the free plan any more)', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, { GROQ_API_KEY: 'q' });
  const models: string[] = [];
  globalThis.fetch = (async (_u: any, init: any) => {
    const m = JSON.parse(init.body).model; models.push(m);
    return m === GROQ_SMALL_DEFAULT ? new Response(JSON.stringify({ choices: [{ message: { content: 'S' } }] })) : new Response('rate', { status: 429 });
  }) as typeof fetch;
  try {
    const r = await generate(env, o);
    assert.equal(r.text, 'S'); assert.ok(models.every((m) => !/llama/.test(m)), models.join());
  } finally { globalThis.fetch = realFetch; }
});

test('v5.15.1: Gemini 400 "invalid argument" (no word "think" in it) is retried without thinkingConfig, then without JSON mode', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g', MODEL_FAST: 'm-fast', MODEL_REASON: 'm-fast' } as any);
  const bodies: any[] = [];
  globalThis.fetch = (async (_u: any, init: any) => {
    const b = JSON.parse(init.body); bodies.push(b);
    const gc = b.generationConfig;
    if (gc.thinkingConfig || gc.responseMimeType) return new Response('{ "error": { "code": 400, "message": "Request contains an invalid argument.", "status": "INVALID_ARGUMENT" } }', { status: 400 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"say":"ok"}' }] } }] }));
  }) as typeof fetch;
  try {
    const r = await generate(env, { ...o, json: true });
    assert.equal(r.text, '{"say":"ok"}'); assert.equal(r.provider, 'gemini:m-fast');
    assert.equal(bodies.length, 3);
    assert.ok(bodies[0].generationConfig.thinkingConfig && bodies[0].generationConfig.responseMimeType);
    assert.ok(!bodies[1].generationConfig.thinkingConfig && bodies[1].generationConfig.responseMimeType);
    assert.ok(!bodies[2].generationConfig.thinkingConfig && !bodies[2].generationConfig.responseMimeType);
    assert.match(bodies[2].systemInstruction.parts[0].text, /ONE valid JSON object/);
  } finally { globalThis.fetch = realFetch; }
});
