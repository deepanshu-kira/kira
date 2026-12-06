import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv } from './helpers.ts';
import { generate } from '../src/ai/provider.ts';

const realFetch = globalThis.fetch;
const gOk = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'G' }] } }] }));
const qOk = () => new Response(JSON.stringify({ choices: [{ message: { content: 'Q' } }] }));
const base = { system: 's', messages: [{ role: 'user' as const, content: 'hi' }], tier: 'reason' as const };

test('streamed chat: Gemini 503 -> the SAME prompt goes to Groq at once (no 2nd Gemini model, no retry), phone is told via onSwitch', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' });
  const calls: string[] = [];
  globalThis.fetch = (async (url: any) => {
    const u = String(url);
    if (u.includes('generativelanguage')) { calls.push('gemini'); return new Response('overloaded', { status: 503 }); }
    if (u.includes('groq')) { calls.push('groq'); return qOk(); }
    throw new Error('unexpected ' + u);
  }) as typeof fetch;
  const sw: string[] = [];
  const r = await generate(env, { ...base, onText: () => undefined, onSwitch: (i) => sw.push(i.failed) });
  globalThis.fetch = realFetch;
  assert.equal(r.provider, 'groq');
  assert.deepEqual(calls, ['gemini', 'groq'], 'one Gemini try only, then Groq');
  assert.deepEqual(sw, ['gemini']);
});

test('non-streamed call (Telegram/background) keeps the old patience: a 5xx is retried once on the same AI', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' });
  let g = 0;
  globalThis.fetch = (async (url: any) => {
    const u = String(url);
    if (u.includes('generativelanguage')) { g++; return g < 2 ? new Response('overloaded', { status: 503 }) : gOk(); }
    throw new Error('unexpected ' + u);
  }) as typeof fetch;
  const r = await generate(env, base);
  globalThis.fetch = realFetch;
  assert.ok(r.provider.startsWith('gemini'));
  assert.equal(g, 2);
});

test('Cloudflare AI binding that hangs is cut off and the next AI answers', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GROQ_API_KEY: 'q' });
  (env as any).AI = { run: () => new Promise(() => undefined) };
  (env as any).CF_CHAT_MODEL = '@cf/x/one';
  globalThis.fetch = (async (url: any) => { if (String(url).includes('groq')) return qOk(); throw new Error('unexpected'); }) as typeof fetch;
  const t0 = Date.now();
  const r = await generate(env, { ...base, onText: () => undefined });
  globalThis.fetch = realFetch;
  assert.equal(r.provider, 'groq');
  assert.ok(Date.now() - t0 < 12000, 'the hung model is cut after ~8 s');
});
