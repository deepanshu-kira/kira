import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv } from './helpers.ts';
import { generate, aiStatus, setOrder, setEnabled, AIUnavailable } from '../src/ai/provider.ts';

const realFetch = globalThis.fetch;
function mockFetch(plan: { gemini?: number; groq?: number }) {
  const calls: string[] = [];
  globalThis.fetch = (async (url: any) => {
    const u = String(url);
    if (u.includes('generativelanguage')) { calls.push('gemini'); return plan.gemini === 200 ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'G' }] } }] })) : new Response('quota', { status: plan.gemini ?? 429 }); }
    if (u.includes('groq')) { calls.push('groq'); return plan.groq === 200 ? new Response(JSON.stringify({ choices: [{ message: { content: 'Q' } }] })) : new Response('down', { status: plan.groq ?? 500 }); }
    throw new Error('unexpected ' + u);
  }) as typeof fetch;
  return calls;
}
const o = { system: 's', messages: [{ role: 'user' as const, content: 'hi' }], tier: 'fast' as const };

test('failover: gemini limit -> same prompt goes to groq, gemini then cools down', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' });
  const calls = mockFetch({ gemini: 429, groq: 200 });
  const r = await generate(env, o);
  assert.equal(r.provider, 'groq');
  const st = await aiStatus(env);
  assert.equal(st.find((x) => x.name === 'gemini')!.status, 'cooldown');
  calls.length = 0;
  await generate(env, o);
  assert.deepEqual(calls, ['groq'], 'gemini is skipped while cooling down');
  globalThis.fetch = realFetch;
});

test('order and on/off are respected, and all-down raises AIUnavailable', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' });
  await setOrder(env, ['groq', 'gemini']);
  let calls = mockFetch({ gemini: 200, groq: 200 });
  assert.equal((await generate(env, o)).provider, 'groq');
  await setEnabled(env, 'groq', false);
  calls = mockFetch({ gemini: 200, groq: 200 });
  assert.equal((await generate(env, o)).provider.startsWith('gemini'), true);
  assert.deepEqual(calls, ['gemini']);
  await setEnabled(env, 'gemini', false);
  await assert.rejects(() => generate(env, o), AIUnavailable);
  globalThis.fetch = realFetch;
});
