// v5.14: 12-hour clock, Telegram alerts, provider chain classes, NVIDIA/OpenRouter/Cloudflare lists, Groq JSON retry, Edge new host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv } from './helpers.ts';
import { fmt12, parseClock, clock12 } from '../src/lib/time.ts';
import { parseHHMM } from '../src/friday/schedule.ts';
import { fmtSlot, fmtSlot24 } from '../src/life/logic.ts';
import { alertBoss, tellBoss, cleanAlert } from '../src/alert.ts';
import { generate, aiStatus, cooldownMs, modelList, cfModels, describeFailure, AIUnavailable, PROVIDER_NAMES, setOrder, getOrder } from '../src/ai/provider.ts';
import { getSetting, setSetting } from '../src/db.ts';
import { watchAi } from '../src/cron.ts';
import { EDGE_HOSTS } from '../src/app/edge.ts';

const realFetch = globalThis.fetch;
const o = { system: 's', messages: [{ role: 'user' as const, content: 'hi' }], tier: 'fast' as const };

test('12-hour display: fmt12 / fmtSlot, with 12 AM / 12 PM and wrap-around', () => {
  assert.equal(fmt12(0), '12:00 AM'); assert.equal(fmt12(15), '12:15 AM'); assert.equal(fmt12(12 * 60), '12:00 PM');
  assert.equal(fmt12(8 * 60 + 30), '8:30 AM'); assert.equal(fmt12(20 * 60 + 5), '8:05 PM'); assert.equal(fmt12(1440 + 60), '1:00 AM'); assert.equal(fmt12(-60), '11:00 PM');
  assert.equal(fmtSlot(19 * 60 + 30), '7:30 PM'); assert.equal(fmtSlot24(19 * 60 + 30), '19:30');
});

test('parseClock: 24h and 12h both work, a bare number is not a time', () => {
  assert.equal(parseClock('20:30'), 1230); assert.equal(parseClock('8:05'), 485); assert.equal(parseClock('8:30 PM'), 1230); assert.equal(parseClock('8pm'), 1200);
  assert.equal(parseClock('8 p.m.'), 1200); assert.equal(parseClock('12:15am'), 15); assert.equal(parseClock('12pm'), 720); assert.equal(parseClock('7:30AM'), 450);
  for (const bad of ['8', '', 'abc', '13pm', '0am', '24:00', '12:60', '8:75 pm']) assert.equal(parseClock(bad), null, bad);
  assert.equal(parseHHMM('11pm'), 1380);
});

test('clock12 shows IST in 12-hour form', () => {
  assert.equal(clock12(Date.parse('2026-12-06T06:00:00Z')), '11:30 AM');
});

test('alertBoss: goes to Telegram at once, same problem only once per window, force bypasses, tokens are cleaned', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, {});
  const sent: string[] = [];
  globalThis.fetch = (async (u: any, init?: any) => { if (String(u).includes('api.telegram.org')) { sent.push(JSON.parse(init.body).text); return new Response('{"ok":true}'); } throw new Error('unexpected'); }) as typeof fetch;
  try {
    assert.equal(await alertBoss(env, 'k1', 'problem AIzaSyA1234567890123456789012345 gsk_abcdefghijklmnop1234'), true);
    assert.equal(await alertBoss(env, 'k1', 'again'), false, 'repeat within 30 min');
    assert.equal(await alertBoss(env, 'k2', 'other problem'), true);
    assert.equal(await alertBoss(env, 'k1', 'forced', { force: true }), true);
    assert.equal(sent.length, 3);
    assert.match(sent[0], /KIRA alert \(\d{1,2}:\d{2} [AP]M IST\)/); assert.ok(!/AIza|gsk_/.test(sent[0]));
    assert.equal(cleanAlert('x'.repeat(2000)).length, 700);
    assert.equal(await tellBoss(env, 'theek'), true); assert.match(sent[3], /✅ KIRA/);
  } finally { globalThis.fetch = realFetch; }
});

test('alertBoss: when nothing can be sent the slot is given back, so the next problem retries', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, {});
  globalThis.fetch = (async () => new Response('no', { status: 500 })) as typeof fetch;
  try {
    assert.equal(await alertBoss(env, 'k', 'x'), false);
    assert.equal(Number((await getSetting(env, 'alert_k')) ?? 0), 0);
  } finally { globalThis.fetch = realFetch; }
});

test('cooldown classes: billing 6h, bad key / retired model 30 min, location 3 min, plain 400 20 s, per-minute 429 60 s', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, { MISTRAL_API_KEY: 'm' });
  const fail = async (status: number, body: string) => {
    globalThis.fetch = (async () => new Response(body, { status })) as typeof fetch;
    const { D1: D } = makeDb(); const e = makeEnv(D, { MISTRAL_API_KEY: 'm' });
    try { await generate(e, o); } catch { /* expected */ }
    const m = (await aiStatus(e)).find((x) => x.name === 'mistral')!;
    return Math.round(((m.cooldownUntil ?? 0) - Date.now()) / 1000);
  };
  try {
    assert.ok((await fail(402, '{"type":"billing_no_api_budget_configured","message":"You need a subscription"}')) > 5 * 3600);
    assert.ok((await fail(401, 'bad key')) > 25 * 60);
    assert.ok((await fail(400, 'User location is not supported for the API use. FAILED_PRECONDITION')) > 150);
    const plain = await fail(400, 'bad request'); assert.ok(plain > 10 && plain <= 20, String(plain));
    const rate = await fail(429, 'slow down'); assert.ok(rate > 50 && rate <= 60, String(rate));
  } finally { globalThis.fetch = realFetch; }
  void env;
  assert.equal(cooldownMs(new Error('AiError: 5028: model was deprecated on 2026-11-20')), 30 * 60_000);
});

test('Cloudflare list: retired Qwen is dropped, order kept, empty means defaults', () => {
  assert.deepEqual(modelList('a, b ,c', ['x']), ['a', 'b', 'c']); assert.deepEqual(modelList('', ['x']), ['x']);
  const { D1 } = makeDb();
  assert.ok(!cfModels(makeEnv(D1, { CF_CHAT_MODEL: '@cf/qwen/qwen3-30b-a3b-fp8' })).some((m) => /qwen3-30b/.test(m)), 'only a retired model set -> defaults');
  assert.deepEqual(cfModels(makeEnv(D1, { CF_CHAT_MODEL: '@cf/qwen/qwen3-30b-a3b-fp8, @cf/google/gemma-4-26b-a4b-it' })), ['@cf/google/gemma-4-26b-a4b-it']);
});

test('Cloudflare: a retired model is skipped and the next model answers; the dead one is not tried again', async () => {
  const { D1 } = makeDb(); const ran: string[] = [];
  const env = makeEnv(D1, { CF_CHAT_MODEL: 'dead-model, good-model', AI: { run: async (m: string) => { ran.push(m); if (m === 'dead-model') throw new Error('AiError: 5028: dead-model was deprecated on 2026-11-20'); return { choices: [{ message: { content: 'ok' } }] }; } } as any });
  await setOrder(env, ['cloudflare']);
  const r = await generate(env, o);
  assert.equal(r.provider, 'cloudflare:good-model');
  ran.length = 0; await generate(env, o);
  assert.deepEqual(ran, ['good-model'], 'dead model skipped for hours');
});

test('NVIDIA and OpenRouter join the chain before Mistral and answer when the others are down', async () => {
  assert.deepEqual([...PROVIDER_NAMES].slice(-3), ['nvidia', 'openrouter', 'mistral']);
  const { D1 } = makeDb(); const env = makeEnv(D1, { NVIDIA_API_KEY: 'n', OPENROUTER_API_KEY: 'r', MISTRAL_API_KEY: 'm' });
  assert.deepEqual((await getOrder(env)).slice(-3), ['nvidia', 'openrouter', 'mistral']);
  const urls: string[] = [];
  globalThis.fetch = (async (u: any, init?: any) => {
    const s = String(u); urls.push(s);
    if (s.includes('nvidia.com')) return new Response('nope', { status: 500 });
    if (s.includes('openrouter.ai')) { assert.ok(!JSON.parse(init.body).response_format, 'no response_format for openrouter'); return new Response(JSON.stringify({ choices: [{ message: { content: 'OR' } }] })); }
    throw new Error('unexpected ' + s);
  }) as typeof fetch;
  try {
    const r = await generate(env, { ...o, json: true });
    assert.match(r.provider, /^openrouter:/);
    assert.ok(urls.some((x) => x.includes('nvidia.com')));
  } finally { globalThis.fetch = realFetch; }
});

test('Groq "Failed to validate JSON" is retried once without response_format', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, { GROQ_API_KEY: 'q' });
  const bodies: any[] = [];
  globalThis.fetch = (async (u: any, init?: any) => {
    const b = JSON.parse(init.body); bodies.push(b);
    return b.response_format ? new Response('{"error":{"message":"Failed to validate JSON. See failed_generation"}}', { status: 400 }) : new Response(JSON.stringify({ choices: [{ message: { content: '{"say":"ok"}' } }] }));
  }) as typeof fetch;
  try {
    const r = await generate(env, { ...o, json: true });
    assert.equal(r.text, '{"say":"ok"}'); assert.equal(bodies.length, 2); assert.ok(!bodies[1].response_format); assert.match(bodies[1].messages[0].content, /ONE valid JSON object/);
  } finally { globalThis.fetch = realFetch; }
});

test('no AI can answer -> Telegram alert goes out; when an AI works again Boss hears "wapas"', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, { GROQ_API_KEY: 'q' });
  const tg: string[] = []; let groqOk = false;
  globalThis.fetch = (async (u: any, init?: any) => {
    const s = String(u);
    if (s.includes('api.telegram.org')) { tg.push(JSON.parse(init.body).text); return new Response('{"ok":true}'); }
    if (s.includes('groq')) return groqOk ? new Response(JSON.stringify({ choices: [{ message: { content: 'Q' } }] })) : new Response('boom', { status: 500 });
    throw new Error('unexpected ' + s);
  }) as typeof fetch;
  try {
    await assert.rejects(() => generate(env, o), AIUnavailable);
    assert.equal(tg.length, 1); assert.match(tg[0], /Koi bhi AI jawab nahi/); assert.equal(await getSetting(env, 'alert_ai_down_open'), '1');
    await assert.rejects(() => generate(env, o), AIUnavailable);
    assert.equal(tg.length, 1, 'same problem is not repeated within 30 minutes: ' + JSON.stringify(tg));
    groqOk = true; await setSetting(env, 'ai_state', '{}'); // clear the cooldown
    assert.equal((await generate(env, o)).provider, 'groq');
    assert.equal(tg.length, 2); assert.match(tg[1], /wapas chal gaya/); assert.equal(await getSetting(env, 'alert_ai_down_open'), '0');
  } finally { globalThis.fetch = realFetch; }
});

test('a wrong key is reported at once with the exact secret name', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, { GROQ_API_KEY: 'q', NVIDIA_API_KEY: 'n' });
  const tg: string[] = [];
  globalThis.fetch = (async (u: any, init?: any) => {
    const s = String(u);
    if (s.includes('api.telegram.org')) { tg.push(JSON.parse(init.body).text); return new Response('{"ok":true}'); }
    if (s.includes('nvidia')) return new Response('{"error":"Unauthorized"}', { status: 401 });
    if (s.includes('groq')) return new Response(JSON.stringify({ choices: [{ message: { content: 'Q' } }] }));
    throw new Error('unexpected');
  }) as typeof fetch;
  try {
    await setOrder(env, ['nvidia', 'groq']);
    assert.equal((await generate(env, o)).provider, 'groq');
    assert.ok(tg.some((t) => /NVIDIA NIM: key galat/.test(t) && /NVIDIA_API_KEY/.test(t)));
  } finally { globalThis.fetch = realFetch; }
  assert.equal(describeFailure('gemini', new Error('x')).hard, false);
});

test('watchAi: heartbeat for the watchdog, alert when every AI is paused, recovery notice', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, { GROQ_API_KEY: 'q' });
  const tg: string[] = [];
  globalThis.fetch = (async (u: any, init?: any) => { if (String(u).includes('api.telegram.org')) { tg.push(JSON.parse(init.body).text); return new Response('{"ok":true}'); } throw new Error('unexpected'); }) as typeof fetch;
  try {
    await watchAi(env, 1_000_000);
    assert.equal(await getSetting(env, 'cron_beat'), '1000000'); assert.equal(tg.length, 0, 'healthy: silent');
    await setSetting(env, 'ai_state', JSON.stringify({ groq: { cooldownUntil: Date.now() + 600_000, lastErr: '429 limit' } }));
    await watchAi(env); assert.equal(tg.length, 1); assert.match(tg[0], /Groq/);
    await setSetting(env, 'ai_state', '{}');
    await watchAi(env); assert.equal(tg.length, 2); assert.match(tg[1], /wapas/);
  } finally { globalThis.fetch = realFetch; }
});

test('Edge: new Microsoft host is first, old host is the fallback', () => {
  assert.match(EDGE_HOSTS.new, /^https:\/\/api\.msedgeservices\.com\/tts\/cognitiveservices\/websocket\/v1$/);
  assert.match(EDGE_HOSTS.old, /speech\.platform\.bing\.com/);
});

test('wrangler: Worker is pinned near Mumbai (Gemini "location not supported" fix) and the version is in step', async () => {
  const { readFileSync } = await import('node:fs');
  const w = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(w, /"placement":\s*\{\s*"region":\s*"aws:ap-south-1"\s*\}/);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const { VERSION } = await import('../src/version.ts');
  assert.equal(pkg.version, VERSION);
});

test('v5.14.2: more plain lists are answered with one AI call; tools with private or long output are not', async () => {
  const { DIRECT_TOOLS, directAnswer } = await import('../src/brain/agent.ts');
  for (const t of ['task_list', 'habit_status', 'goal_list', 'list_rules', 'skill_market_status']) assert.ok(DIRECT_TOOLS.has(t), t);
  for (const t of ['mail_unread', 'calendar_today', 'web_ask', 'portfolio']) assert.ok(!DIRECT_TOOLS.has(t), t);
  assert.equal(directAnswer('task_list', '#1 report - kal', 'mere tasks'), '#1 report - kal');
});
