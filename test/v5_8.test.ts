import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv } from './helpers.ts';
import { generate, aiStatus, PROVIDER_NAMES } from '../src/ai/provider.ts';

const realFetch = globalThis.fetch;
const o = { system: 's', messages: [{ role: 'user' as const, content: 'hi' }], tier: 'fast' as const };

test('v5.15: default order is gemini, cloudflare, groq, nvidia, openrouter (Cerebras and Mistral need a card/subscription now, so they are gone)', () => {
  assert.deepEqual([...PROVIDER_NAMES], ['gemini', 'cloudflare', 'groq', 'nvidia', 'openrouter']);
});

test('v5.8: gemini limit -> nvidia answers (OpenAI-compatible call, <think> text removed)', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g', NVIDIA_API_KEY: 'n', OPENROUTER_API_KEY: 'r' });
  const urls: string[] = [];
  globalThis.fetch = (async (url: any) => {
    const u = String(url); urls.push(u);
    if (u.includes('generativelanguage')) return new Response('quota', { status: 429 });
    if (u.includes('nvidia.com')) return new Response(JSON.stringify({ choices: [{ message: { content: '<think>hmm</think>{"say":"ok"}' } }] }));
    throw new Error('unexpected ' + u);
  }) as typeof fetch;
  const r = await generate(env, o);
  assert.match(r.provider, /^nvidia:/);
  assert.equal(r.text, '{"say":"ok"}');
  assert.ok(!urls.some((u) => u.includes('openrouter')), 'openrouter is not touched while nvidia works');
  const st = await aiStatus(env);
  assert.equal(st.find((x) => x.name === 'openrouter')!.status, 'ok');
  globalThis.fetch = realFetch;
});

test('v5.8: groq 413 (request too big for its minute limit) puts groq on cooldown and nvidia answers', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GROQ_API_KEY: 'q', NVIDIA_API_KEY: 'n' });
  globalThis.fetch = (async (url: any) => {
    const u = String(url);
    if (u.includes('groq')) return new Response('too large', { status: 413 });
    if (u.includes('nvidia.com')) return new Response(JSON.stringify({ choices: [{ message: { content: 'M' } }] }));
    throw new Error('unexpected ' + u);
  }) as typeof fetch;
  const r = await generate(env, o);
  assert.match(r.provider, /^nvidia:/);
  assert.equal((await aiStatus(env)).find((x) => x.name === 'groq')!.status, 'cooldown');
  globalThis.fetch = realFetch;
});

test('v5.8: Workers AI answers in the OpenAI shape (Qwen3) are understood', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { AI: { run: async () => ({ choices: [{ message: { content: 'CF' } }] }) } as any });
  const r = await generate(env, o);
  assert.equal(r.text, 'CF');
  assert.match(r.provider, /^cloudflare:/);
});

// ---- v5.8 limits: smart cooldown
import { retryAfterMs, cooldownMs } from '../src/ai/provider.ts';

test('v5.8 limits: the wait a provider asks for is read from the header or the error text', () => {
  assert.equal(retryAfterMs(new Response('', { headers: { 'retry-after': '7' } }), ''), 7000);
  assert.equal(retryAfterMs(null, '{"error":{"details":[{"retryDelay":"37s"}]}}'), 37000);
  assert.equal(retryAfterMs(null, 'Rate limit reached. Please try again in 12.5s.'), 12500);
  assert.equal(retryAfterMs(null, 'Please try again in 1m30s'), 90000);
  assert.equal(retryAfterMs(null, 'quota'), undefined);
});

test('v5.8 limits: a per-minute 429 cools a provider for about a minute (not 5), a daily quota for 30', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' });
  globalThis.fetch = (async (url: any) => String(url).includes('generativelanguage')
    ? new Response('{"error":{"code":429,"message":"rate"}}', { status: 429 })
    : new Response(JSON.stringify({ choices: [{ message: { content: 'Q' } }] }))) as typeof fetch;
  try {
    await generate(env, o);
    const g = (await aiStatus(env)).find((x) => x.name === 'gemini')!;
    const left = (g.cooldownUntil ?? 0) - Date.now();
    assert.ok(left > 30_000 && left <= 61_000, `cooldown ${left}`);
  } finally { globalThis.fetch = realFetch; }
  globalThis.fetch = (async (url: any) => String(url).includes('generativelanguage')
    ? new Response('{"error":{"message":"Quota exceeded for metric generate_content_free_tier_requests, limit: 1500, PerDay"}}', { status: 429 })
    : new Response(JSON.stringify({ choices: [{ message: { content: 'Q' } }] }))) as typeof fetch;
  try {
    const { D1: D2 } = makeDb();
    const env2 = makeEnv(D2, { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' });
    await generate(env2, o);
    const g = (await aiStatus(env2)).find((x) => x.name === 'gemini')!;
    assert.ok((g.cooldownUntil ?? 0) - Date.now() > 25 * 60_000, 'daily quota -> long cooldown');
  } finally { globalThis.fetch = realFetch; }
  assert.equal(cooldownMs(new Error('x')), 60_000); // v5.14: every failure pauses that AI
});

// ---- v5.8 Android source checks (no emulator here: these guard the shape of the fixes)
import { readFileSync } from 'node:fs';
const A = 'android/app/src/main/java/com/kira/app/';
const kt = (f: string) => readFileSync(A + f, 'utf8');

test('v5.8 wake training: sticky popup, screen kept on, short and forgiving, noise measured before the beep', () => {
  const main = kt('MainActivity.kt'), wd = kt('WakeDetector.kt'), dsp = kt('WakeDsp.kt'), hud = kt('Hud.kt');
  assert.match(main, /\.sticky\(\)/); assert.match(main, /FLAG_KEEP_SCREEN_ON/);
  assert.match(hud, /setCancelable\(false\)/); assert.match(hud, /setCanceledOnTouchOutside\(false\)/);
  assert.match(wd, /PHRASES = listOf\("Hey Kira", "Kira", "Suno Kira"\)/); assert.match(wd, /TAKES = 4/);
  assert.match(wd, /MicService\.running\(\)/, 'waits for the mic service to let go');
  assert.match(wd, /3500/); assert.match(wd, /5000/);
  assert.match(dsp, /maxFrames/); assert.match(dsp, /quiet: ShortArray\? = null/);
  assert.doesNotMatch(wd, /onDone\(if \(cancel\) null else "Awaaz record nahi ho payi\.?"\)/, 'one failed take is no longer fatal');
});

test('v5.8 home: banner + 2x2 cards + pill bar + separate chat; server URL no longer in the header', () => {
  const main = kt('MainActivity.kt');
  assert.match(main, /private fun showChat\(on: Boolean\)/); assert.match(main, /override fun onBackPressed\(\) \{ if \(chatMode\)/);
  assert.match(main, /card\("Dashboard"/); assert.match(main, /card\("Chat History"/); assert.match(main, /private fun moreMenu\(\)/);
  assert.match(main, /pill = LinearLayout/); assert.doesNotMatch(main, /store\.server\.removePrefix\("https:\/\/"\)\)/);
  assert.match(kt('CoreView.kt'), /var onState/);
});

test('v5.8 app message: a slow/busy server is not reported as "no internet"', () => {
  assert.match(kt('OfflineBrain.kt'), /serverSlow: Boolean = false/); assert.match(kt('OfflineBrain.kt'), /internet chal raha hai par server ya AI abhi busy/);
  assert.equal((kt('MainActivity.kt').match(/serverSlow = true/g) ?? []).length, 2);
});

test('v5.8 live: the phone sets only the setup fields the token left unlocked', () => {
  const lc = kt('LiveClient.kt');
  assert.match(lc, /lockedStep == "bare"/); assert.match(lc, /optString\("locked", "full"\)/);
});

test('v5.8 limits: big Groq model 429 -> small Groq model answers; background work stops at 70% of the cap', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GROQ_API_KEY: 'q' });
  const models: string[] = [];
  globalThis.fetch = (async (url: any, init: any) => {
    const m = JSON.parse(init.body).model; models.push(m);
    return m === 'openai/gpt-oss-20b' ? new Response(JSON.stringify({ choices: [{ message: { content: 'S' } }] })) : new Response('rate', { status: 429 });
  }) as typeof fetch;
  try {
    const r = await generate(env, o);
    assert.equal(r.text, 'S'); assert.equal(models.length, 2);
  } finally { globalThis.fetch = realFetch; }
  const { D1: D3 } = makeDb();
  const env3 = makeEnv(D3, { GROQ_API_KEY: 'q', GROQ_DAILY_CAP: '10' } as any);
  const { bumpUsage } = await import('../src/db.ts');
  for (let i = 0; i < 7; i++) await bumpUsage(env3, 'groq');
  globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }))) as typeof fetch;
  try {
    await assert.rejects(() => generate(env3, { ...o, background: true }), /background|unavailable|cap/i);
    assert.equal((await generate(env3, o)).text, 'ok', 'chat still has the last 30%');
  } finally { globalThis.fetch = realFetch; }
});

test('v5.8 banner: /state carries a short brief and the home banner rotates it', () => {
  assert.match(readFileSync('src/app/routes.ts', 'utf8'), /brief: \{ task:/);
  const m = kt('MainActivity.kt');
  assert.match(m, /briefLine/); assert.match(m, /Agla task: /); assert.match(m, /bg \{ try \{ \/\/ banner lines/);
});
