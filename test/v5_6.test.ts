// v5.6: faster chat (fewer database round trips, Gemini thinking off, no waiting on limits) and YouTube polish (voice shortcuts, short caches).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { generate, quotaPressure } from '../src/ai/provider.ts';
import { addUsage } from '../src/db.ts';
import { quickIntent } from '../src/brain/intents.ts';
import { gget, gcached, gcacheClear, gpost } from '../src/google/client.ts';
import { encrypt } from '../src/security/crypto.ts';
import { setSetting } from '../src/db.ts';
import { channelSummary } from '../src/google/youtube.ts';

const realFetch = globalThis.fetch;
const o = { system: 's', messages: [{ role: 'user' as const, content: 'hi' }], tier: 'fast' as const };
const gemOk = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'G' }] } }] }));

/** counts every D1 statement that is prepared */
function counted(D1: D1Database) {
  const n = { c: 0 };
  const prepare = D1.prepare.bind(D1);
  (D1 as any).prepare = (sql: string) => { n.c++; return prepare(sql); };
  return n;
}

test('provider: a warm call needs no AI-state reads at all, and a plain success writes nothing', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g' });
  globalThis.fetch = (async () => gemOk()) as typeof fetch;
  try {
    await generate(env, o); // cold: loads the state (2 queries), counts the call, saves the first health note
    const n = counted(D1);
    await generate(env, o);
    await generate(env, o);
    // only the usage counter is written (one statement per call); no settings read, no ai_state read/write
    assert.ok(n.c <= 2, `expected at most 2 statements for 2 warm calls, got ${n.c}`);
    assert.equal(await quotaPressure(env) > 0, true);
    assert.equal(n.c <= 2, true, 'quotaPressure uses the cache too');
  } finally { globalThis.fetch = realFetch; }
});

test('provider: Gemini thinking is off for the fast tier, small for the reason tier, and a model that rejects it is asked again without it', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g', MODEL_FAST: 'think-fast', MODEL_REASON: 'think-reason' });
  const bodies: any[] = [];
  let rejectOnce = true;
  globalThis.fetch = (async (_u: any, init: any) => {
    const b = JSON.parse(init.body); bodies.push(b);
    if (b.generationConfig.thinkingConfig && String(_u).includes('think-fast') && rejectOnce) { rejectOnce = false; return new Response('Unable to submit request because thinking is not supported', { status: 400 }); }
    return gemOk();
  }) as typeof fetch;
  try {
    const r = await generate(env, o);
    assert.equal(r.text, 'G');
    assert.equal(bodies.length, 2);
    assert.deepEqual(bodies[0].generationConfig.thinkingConfig, { thinkingBudget: 0 });
    assert.equal('thinkingConfig' in bodies[1].generationConfig, false, 'retried without it');
    await generate(env, o);
    assert.equal('thinkingConfig' in bodies[2].generationConfig, false, 'and remembered');
    const r2 = await generate(env, { ...o, tier: 'reason', system: 's2' });
    assert.equal(r2.text, 'G');
    assert.deepEqual(bodies[3].generationConfig.thinkingConfig, { thinkingBudget: 384 });
  } finally { globalThis.fetch = realFetch; }
});

test('provider: GEMINI_THINKING=default sends nothing extra; a 429 is not retried on the same model', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q', MODEL_FAST: 'limit-fast', GEMINI_THINKING: 'default' });
  const seen: string[] = [];
  globalThis.fetch = (async (u: any, init: any) => {
    const url = String(u);
    if (url.includes('generativelanguage')) { seen.push('gemini'); assert.equal('thinkingConfig' in JSON.parse(init.body).generationConfig, false); return new Response('quota', { status: 429 }); }
    seen.push('groq'); return new Response(JSON.stringify({ choices: [{ message: { content: 'Q' } }] }));
  }) as typeof fetch;
  const t0 = Date.now();
  try {
    const r = await generate(env, o);
    assert.equal(r.provider, 'groq');
    assert.deepEqual(seen, ['gemini', 'groq'], 'one Gemini try, then straight to Groq');
    assert.ok(Date.now() - t0 < 500, 'no waiting between the two');
  } finally { globalThis.fetch = realFetch; }
});

test('provider: a daily-usage change made elsewhere is seen at once (the cache is dropped)', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'g', AI_DAILY_CAP: '10' });
  globalThis.fetch = (async () => gemOk()) as typeof fetch;
  try {
    await generate(env, o);
    assert.ok((await quotaPressure(env)) < 0.8);
    await addUsage(env, 'gemini', 9);
    assert.ok((await quotaPressure(env)) >= 0.8);
  } finally { globalThis.fetch = realFetch; }
});

test('YouTube voice shortcuts: reads run as plain code, and ordinary sentences are left alone', () => {
  const tool = (t: string) => { const q = quickIntent(t); return q && q.kind === 'tool' ? q.name : q ? `${q.kind}:${(q as any).text}` : null; };
  for (const t of ['mere subscribers kitne hain', 'kitne subscribers hain', 'youtube subscribers', 'how many subscribers do i have', 'meri latest video kaisi chal rahi hai', 'channel stats']) assert.equal(tool(t), 'youtube_stats', t);
  for (const t of ['mere videos dikhao', 'videos', 'meri videos']) assert.equal(tool(t), 'youtube_videos', t);
  for (const t of ['comments dikhao', 'naye comments', 'mere youtube comments']) assert.equal(tool(t), 'youtube_comments', t);
  assert.equal(tool('mere playlists'), 'youtube_playlists');
  assert.equal(tool('comments ka mood'), 'studio_mood');
  assert.equal(tool('content plan dikhao'), 'studio_plan_list');
  assert.equal(tool('mera plan dikhao'), 'cmd:/plan', 'the day plan still works');
  assert.equal(tool('channel audit karo'), 'studio_channel_audit');
  for (const t of ['video kaise banate hain', 'subscribers badhane ke tips', 'comment kaise kare', 'playlist banao', 'video delete karo', 'mera naya video idea do', 'kya video upload karna chahiye']) assert.equal(tool(t), null, t);
});

test('Google: the access token is decrypted once; reads are cached for a moment and any write empties the cache', async () => {
  const { D1 } = makeDb();
  const key = Buffer.alloc(32, 9).toString('base64');
  const env = makeEnv(D1, { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's', TOKEN_ENC_KEY: key });
  await setSetting(env, 'g_refresh', await encrypt(key, 'refresh'));
  await setSetting(env, 'g_access', await encrypt(key, 'ACCESS'));
  await setSetting(env, 'g_access_exp', String(Date.now() + 3_000_000));
  const f = stubFetch({ 'googleapis.com': { ok: true } });
  try {
    await gget(env, 'https://www.googleapis.com/youtube/v3/channels');
    const n = counted(D1);
    await gget(env, 'https://www.googleapis.com/youtube/v3/channels');
    await gget(env, 'https://www.googleapis.com/youtube/v3/channels');
    assert.equal(n.c, 0, 'no settings read for the token on later calls');
    assert.equal(f.calls.length, 3);

    let runs = 0;
    const run = () => gcached(env, 'k', 60_000, async () => ++runs);
    assert.equal(await run(), 1); assert.equal(await run(), 1);
    await gpost(env, 'https://www.googleapis.com/youtube/v3/comments', { a: 1 });
    assert.equal(await run(), 2, 'a write empties the cache');
    gcacheClear(env);
    assert.equal(await run(), 3);
  } finally { f.restore(); }
});

test('YouTube stats: the uploads playlist is asked at the same time as the channel once its id is known, and a repeat within a minute costs nothing', async () => {
  const { D1 } = makeDb();
  const key = Buffer.alloc(32, 3).toString('base64');
  const env = makeEnv(D1, { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's', TOKEN_ENC_KEY: key });
  await setSetting(env, 'g_refresh', await encrypt(key, 'refresh'));
  await setSetting(env, 'g_access', await encrypt(key, 'ACCESS'));
  await setSetting(env, 'g_access_exp', String(Date.now() + 3_000_000));
  const f = stubFetch({
    '/channels?': { items: [{ id: 'UCabc', snippet: { title: 'Mera Channel' }, statistics: { subscriberCount: '120', viewCount: '5000', videoCount: '9' }, contentDetails: { relatedPlaylists: { uploads: 'UUabc' } } }] },
    '/playlistItems?': { items: [{ contentDetails: { videoId: 'vid1' } }] },
    '/videos?': { items: [{ snippet: { title: 'Pehli video' }, statistics: { viewCount: '77', likeCount: '5', commentCount: '2' } }] },
  });
  try {
    const a = await channelSummary(env);
    assert.match(a, /Mera Channel/); assert.match(a, /Subscribers: 120/); assert.match(a, /Pehli video \| views 77/);
    const after1 = f.calls.length;
    assert.equal(after1, 3);
    const b = await channelSummary(env);
    assert.equal(b, a); assert.equal(f.calls.length, after1, 'second answer came from the short cache');
    gcacheClear(env);
    await channelSummary(env);
    assert.equal(f.calls.length, after1 + 3);
    // with the playlist id known the channel and the playlist were requested together (before the channel answered)
    assert.ok(f.calls.slice(after1).some((u) => u.includes('playlistId=UUabc')));
  } finally { f.restore(); }
});

// ---- the agent turn (handleText)
import { handleText } from '../src/brain/agent.ts';

const gem = (obj: unknown) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
async function agentSetup(answer: unknown) {
  const { D1, db } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'k' } as any);
  await setSetting(env, 'quiet_start', 'off');
  const bodies: string[] = [];
  const f = stubFetch({ generativelanguage: (u: string) => u.includes('streamGenerateContent') ? new Response(`data: ${JSON.stringify(answer)}\n\n`) : answer });
  const stub = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => { if (String(i).includes('enerateContent')) bodies.push(String(init?.body ?? '')); return stub(i, init); }) as typeof fetch;
  return { env, db, bodies, restore: () => f.restore() };
}
const LONG = 'Boss, ' + 'ye ek lamba jawab hai '.repeat(12);
const HARD = 'compare karo SIP aur FD detail mein samjhao';

test('agent: an answer that is streamed to the app skips the extra check pass; the same question without a stream still gets it', async () => {
  const a = await agentSetup(gem({ say: LONG, tool: null, remember: [] }));
  try {
    await handleText(a.env, 'app', HARD, { onEvent: () => undefined });
    assert.equal(a.bodies.length, 1, 'streamed: one AI call only');
    a.bodies.length = 0;
    await handleText(a.env, 'app', HARD, {});
    assert.equal(a.bodies.length, 2, 'not streamed (Telegram): answer + check');
  } finally { a.restore(); }
});

test('agent: the chat summary is rebuilt after the answer (handed to bg), never in front of it', async () => {
  const a = await agentSetup(gem({ say: 'theek hai Boss', tool: null, remember: [] }));
  try {
    for (let i = 0; i < 16; i++) await a.env.DB.prepare('INSERT INTO messages(chat,role,content,ts) VALUES(?,?,?,?)').bind('app', i % 2 ? 'assistant' : 'user', `purani baat ${i}`, Date.now() - 100000 + i).run();
    const later: Promise<unknown>[] = [];
    await handleText(a.env, 'app', 'namaste', { bg: (p) => { later.push(p); } });
    assert.equal(a.bodies.length, 1, 'the answer did not wait for the summary call');
    assert.equal(later.length, 1, 'the summary job was handed over');
    await Promise.all(later);
    assert.equal(a.bodies.length, 2, 'the summary call ran afterwards');
    const row = await a.env.DB.prepare('SELECT summary FROM chat_summary WHERE chat=?').bind('app').first<{ summary: string }>();
    assert.ok(row && row.summary.length > 0);
  } finally { a.restore(); }
});

test('agent: a simple question stays on the fast model for the answer after a tool too', async () => {
  const seq = [gem({ say: '', tool: { name: 'search_memory', args: { query: 'shaam' } }, remember: [] }), gem({ say: 'Abhi shaam hai Boss.', tool: null, remember: [] })];
  let i = 0;
  const a = await agentSetup(undefined);
  a.restore();
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'k', MODEL_FAST: 'fast-m', MODEL_REASON: 'reason-m' } as any);
  await setSetting(env, 'quiet_start', 'off');
  const urls: string[] = [];
  const f = stubFetch({ generativelanguage: (u: string) => { urls.push(u); const v = seq[Math.min(i++, 1)]; return u.includes('streamGenerateContent') ? new Response(`data: ${JSON.stringify(v)}\n\n`) : v; } });
  try {
    const r = await handleText(env, 'app', 'meri purani yaad se batao ki shaam ko kya karta hoon', { onEvent: () => undefined });
    assert.match(r.text, /shaam/);
    assert.equal(urls.length, 2);
    assert.ok(urls.every((u) => u.includes('fast-m')), 'both steps used the fast model: ' + urls.join(' '));
  } finally { f.restore(); }
});

test('agent: a streamed answer is written once (no "spoken" copy asked for), a plain one still gets both', async () => {
  const a = await agentSetup(gem({ say: 'theek hai Boss', tool: null, remember: [] }));
  try {
    const r = await handleText(a.env, 'app', 'namaste', { onEvent: () => undefined });
    assert.equal(r.spoken, 'theek hai Boss', 'spoken falls back to the said text');
    assert.ok(!/"spoken":/.test(JSON.parse(a.bodies[0]).systemInstruction.parts[0].text), 'prompt does not ask for spoken');
    a.bodies.length = 0;
    await handleText(a.env, 'app', 'namaste', {});
    assert.ok(/"spoken":/.test(JSON.parse(a.bodies[0]).systemInstruction.parts[0].text));
  } finally { a.restore(); }
});
