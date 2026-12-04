// Phase 12: YouTube upload/edit tools, YouTube skills, smarter WhatsApp name matching.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { executeTool, approvePending } from '../src/tools/exec.ts';
import { cleanMeta } from '../src/google/youtube.ts';
import { claimOutbox, finishOutbox } from '../src/app/outbox.ts';
import { incomingWhatsApp, waAllow, waMatches, normName } from '../src/app/wa.ts';
import { setSetting } from '../src/db.ts';
import { agentTools, routeAgent } from '../src/brain/router.ts';

async function setup(routes: Record<string, unknown> = {}) {
  const { D1, db } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'k', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'sec', TOKEN_ENC_KEY: Buffer.alloc(32, 7).toString('base64') } as any);
  const { encrypt } = await import('../src/security/crypto.ts');
  await setSetting(env, 'g_access', await encrypt(env.TOKEN_ENC_KEY!, 'ACCESS'));
  await setSetting(env, 'g_access_exp', String(Date.now() + 3_000_000));
  await setSetting(env, 'g_refresh', await encrypt(env.TOKEN_ENC_KEY!, 'REFRESH'));
  return { env, db, f: stubFetch(routes) };
}

test('cleanMeta: limits, tag budget, Shorts tag, no angle brackets', () => {
  const m = cleanMeta({ title: '  Mera <b>Short</b>  ', description: '', tags: '#vlog, Vlog, travel india,, ' + 'x'.repeat(100), kind: 'short' });
  assert.equal(m.title, 'Mera bShort/b #Shorts');
  assert.deepEqual(m.tags.slice(0, 2), ['vlog', 'travel india']);
  assert.ok(m.tags.every((t) => t.length <= 30));
  const many = cleanMeta({ title: 'x', tags: Array.from({ length: 200 }, (_, i) => `tag${i}word`) });
  assert.ok(many.tags.join(',').length <= 500);
  const long = cleanMeta({ title: 'a'.repeat(300), description: 'é'.repeat(6000) });
  assert.equal(long.title.length, 100); assert.ok(new TextEncoder().encode(long.description).length <= 5000);
  const withDesc = cleanMeta({ title: 'Hi', description: 'caption', kind: 'short' });
  assert.equal(withDesc.title, 'Hi'); assert.match(withDesc.description, /#Shorts$/);
});

test('youtube_upload: exact preview, private by default, session goes to the phone only after approval and is wiped afterwards', async () => {
  const { env, db, f } = await setup({ 'upload/youtube/v3/videos': new Response('{}', { status: 200, headers: { location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=ABC' } }) });
  await setSetting(env, 'voice_open', '0'); // strict lock policy = Boss's voice_open switch OFF
  try {
    const r = await executeTool(env, 'youtube_upload', { title: 'Delhi vlog', description: 'Maza aaya', tags: 'delhi, vlog', kind: 'short', size: 5_000_000, mime: 'video/mp4', ref: 'r1' }, 'owner');
    assert.ok(r.pending); assert.match(r.pending!.preview, /SHORT/); assert.match(r.pending!.preview, /PRIVATE/); assert.match(r.pending!.preview, /delhi, vlog/);
    assert.equal(f.calls.filter((u) => u.includes('upload/youtube')).length, 0, 'nothing is sent to YouTube before approval');
    assert.equal((db.prepare('SELECT COUNT(*) n FROM outbox').get() as any).n, 0);
    const out = await approvePending(env, r.pending!.id);
    assert.match(out, /Upload taiyar/);
    const items = await claimOutbox(env);
    assert.equal(items.length, 1);
    assert.equal((items[0].payload as any).action, 'yt_upload'); assert.match((items[0].payload as any).session, /upload_id=ABC/);
    await finishOutbox(env, items[0].id, true, 'ok');
    assert.ok(!String((db.prepare('SELECT payload FROM outbox').get() as any).payload).includes('upload_id'), 'session url is wiped once the phone has it');
    const bad = await executeTool(env, 'youtube_upload', { title: 'x', privacy: 'everyone' }, 'owner');
    assert.equal(bad.ok, false);
    const locked = await executeTool(env, 'youtube_upload', { title: 'x' }, 'owner', { locked: true });
    assert.equal(locked.ok, false, 'not on a locked phone');
  } finally { f.restore(); }
});

test('youtube_update: shows before and after, keeps what was not asked to change', async () => {
  let put: any = null;
  const real = globalThis.fetch;
  const { env, f } = await setup({ 'youtube/v3/videos': { items: [{ id: 'vid123abc', snippet: { title: 'Old', description: 'old cap', tags: ['a'], categoryId: '24' } }] } });
  const wrapped = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => { if (init?.method === 'PUT') { put = JSON.parse(init.body); return new Response('{}'); } return wrapped(i, init); }) as typeof fetch;
  try {
    const r = await executeTool(env, 'youtube_update', { video_id: 'vid123abc', tags: 'new1, new2' }, 'owner');
    assert.ok(r.pending); assert.match(r.pending!.preview, /pehle: a/); assert.match(r.pending!.preview, /ab: new1, new2/); assert.ok(!/Title/.test(r.pending!.preview));
    await approvePending(env, r.pending!.id);
    assert.equal(put.snippet.title, 'Old'); assert.equal(put.snippet.categoryId, '24'); assert.deepEqual(put.snippet.tags, ['new1', 'new2']);
  } finally { globalThis.fetch = real; f.restore(); }
});

test('YouTube skills: tags, check, chapters, hashtags, caption draft', async () => {
  const { env, f } = await setup();
  try {
    const run = async (n: string, a: Record<string, unknown> = {}) => (await executeTool(env, n, a, 'ai')).text;
    assert.match(await run('skill_yt_tags', { topic: 'Delhi street food vlog' }), /delhi street food vlog/);
    assert.match(await run('skill_yt_check', { title: 'Hi', description: '', kind: 'short' }), /vertical/);
    assert.match(await run('skill_yt_chapters', { lines: '0:00 Intro\n1:10 Part one\n2:30 Part two' }), /Chapters theek hain/);
    assert.match(await run('skill_yt_chapters', { lines: '0:05 Intro\n0:10 A' }), /0:00/);
    assert.match(await run('skill_yt_hashtags', { topic: 'cricket highlights', short: 1 }), /^#Shorts/);
    assert.match(await run('skill_yt_caption_draft', { topic: 'Goa trip', short: 1 }), /#Shorts/);
  } finally { f.restore(); }
});

test('router: tube agent can upload/update but not send mail; upload words route to tube', () => {
  assert.equal(routeAgent('ye short upload karo caption aur tags ke saath'), 'tube');
  assert.ok(agentTools('tube').has('youtube_upload') && agentTools('tube').has('youtube_update') && agentTools('tube').has('skill_yt_tags'));
  assert.ok(!agentTools('mail').has('youtube_upload') && !agentTools('scout').has('youtube_upload'));
});

test('WhatsApp names: emoji, counters and case do not break the allow-list; whole words only', async () => {
  assert.equal(normName('Mom ❤️ (3 messages)'), 'mom');
  assert.ok(waMatches('mom', 'Mom ❤️')); assert.ok(waMatches('raj', 'Raj Sharma')); assert.ok(!waMatches('raj', 'Rajesh'));
  assert.ok(waMatches('+91 98765 43210', '+91 98765 43210')); assert.ok(!waMatches('ab', 'abc'));
  assert.ok(waMatches('मम्मी', 'मम्मी ❤️'));
  const { env, f } = await setup();
  try {
    await waAllow(env, 'Mom', true);
    assert.match((await incomingWhatsApp(env, 'Mom ❤️ (2 messages)', 'aa jao'))!.say!, /ne likha: aa jao/);
    const r = await incomingWhatsApp(env, 'Stranger', 'hello');
    assert.equal(r.ignore, true); assert.equal(r.reason, 'not_allowed'); assert.equal(r.name, 'Stranger');
  } finally { f.restore(); }
});
