// v5.2 YouTube Pro. Google and Gemini are stubbed: nothing here talks to a real channel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { appRoutes } from '../src/app/routes.ts';
import { createPairCode, redeemPairCode } from '../src/app/devices.ts';
import { chapterBlock, parseAnalysis, parseStoryboard, saveAnalysis, loadAnalysis } from '../src/ai/ytvideo.ts';
import { videoIdFrom } from '../src/google/ytx.ts';
import { scriptToSrt } from '../src/skills/youtube.ts';
import { parseReplies, ytProTools } from '../src/tools/ytpro.ts';
import { getTool } from '../src/tools/registry.ts';
import { AUTO_OK } from '../src/app/autopilot.ts';
import { YT_ACT_TOOLS } from '../src/app/ytroutes.ts';

const env = () => { const { D1 } = makeDb(); return makeEnv(D1); };
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('v5.2: video id from the usual link shapes', () => {
  for (const s of ['dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1', 'https://youtube.com/shorts/dQw4w9WgXcQ']) assert.equal(videoIdFrom(s), 'dQw4w9WgXcQ');
  assert.equal(videoIdFrom('https://example.com/x'), '');
});

test('v5.2: model JSON is re-typed and clipped; bad chapter lists are dropped', () => {
  const a = parseAnalysis('```json\n{"titles":["<b>Title</b>"],"description":"d <script>","tags":["a","a","b"],"hook":{"score":99},"category":"tech"}\n```')!;
  assert.ok(!/[<>]/.test(a.titles[0] + a.description));
  assert.deepEqual(a.tags, ['a', 'b']);
  assert.equal(a.hook.score, 10);
  assert.equal(a.categoryId, '28');
  assert.equal(parseAnalysis('not json'), null);
  assert.equal(chapterBlock([{ time: '0:05', title: 'x' }, { time: '0:20', title: 'y' }, { time: '0:40', title: 'z' }]), '');
  assert.match(chapterBlock([{ time: '0:00', title: 'x' }, { time: '0:20', title: 'y' }, { time: '0:40', title: 'z' }]), /^0:00 x/);
});

test('v5.2: storyboard keeps only clean scenes', () => {
  const b = parseStoryboard('{"title":"T","tags":["x"],"scenes":[{"screen":"a | <b>","voice":"line\\nbreak"},{}]}')!;
  assert.equal(b.scenes.length, 1);
  assert.ok(!/[<>|\n]/.test(b.scenes[0].screen + b.scenes[0].voice));
  assert.equal(parseStoryboard('{"scenes":[]}'), null);
});

test('v5.2: SRT and reply lines', () => {
  assert.match(scriptToSrt('Namaste dosto. Aaj SEO seekhenge.', 10), /^1\n00:00:00,200 --> /);
  assert.deepEqual(parseReplies('Ugabcdefghij12 | Shukriya!\nUgabcdefghij13 | SKIP\nUgabcdefghij14 | dekho https://x.test'), [{ id: 'Ugabcdefghij12', text: 'Shukriya!' }]);
  assert.throws(() => parseReplies('kuch bhi'));
});

test('v5.2: every channel change is L2 and risky ones never run on Autopilot', () => {
  for (const name of YT_ACT_TOOLS) assert.equal(getTool(name)?.level, 'L2', name);
  for (const name of ['youtube_video_delete', 'youtube_comment_delete', 'youtube_set_privacy', 'youtube_schedule', 'youtube_channel_update', 'youtube_caption_upload', 'youtube_upload']) assert.ok(!AUTO_OK.has(name), name);
  assert.equal(new Set(ytProTools.map((t) => t.name)).size, ytProTools.length);
});

test('v5.2: an approval keeps the draft Boss saw, even when a newer draft appears', async () => {
  const e = env();
  const first = await saveAnalysis(e, parseAnalysis('{"titles":["Pehla draft"],"description":"one"}')!);
  const f = stubFetch({});
  try {
    const tool = getTool('youtube_apply_seo')!;
    const args: Record<string, unknown> = { video_id: 'dQw4w9WgXcQ' };
    // preview needs Google; it must pin the draft id before it gets that far
    await tool.preview!(e, args).catch(() => undefined);
    assert.equal(args.draft_id, first);
    await saveAnalysis(e, parseAnalysis('{"titles":["Doosra draft"],"description":"two"}')!);
    assert.equal((await loadAnalysis(e, String(args.draft_id)))!.titles[0], 'Pehla draft');
  } finally { f.restore(); }
});

test('v5.2: YouTube routes need a device token, respect lock and STOP, and refuse unknown tools', async () => {
  const e = env();
  const tok = (await redeemPairCode(e, await createPairCode(e), 'test'))!;
  const post = (path: string, body: unknown, auth = tok) => appRoutes.request(path, { method: 'POST', headers: { authorization: 'Bearer ' + auth, 'content-type': 'application/json' }, body: JSON.stringify(body) }, e);
  assert.equal((await post('/yt/storyboard', { topic: 'x' }, 'galat')).status, 401);
  assert.equal((await post('/yt/storyboard', { topic: 'x', locked: true })).status, 403);
  assert.equal((await post('/yt/storyboard', {})).status, 400);
  assert.equal((await post('/yt/act', { tool: 'mail_send', args: {} })).status, 400);
  assert.equal((await post('/yt/thumbnail', { video_id: 'dQw4w9WgXcQ', data: '!!' })).status, 413);
});

test('v5.2: dashboard wiring', () => {
  const html = read('../public/dashboard/index.html'), js = read('../public/dashboard/youtube.js');
  assert.ok(html.indexOf('youtube.js') < html.indexOf('"dash.js"'));
  assert.match(read('../public/dashboard/sw.js'), /youtube\.js/);
  assert.match(read('../public/dashboard/dash.js'), /YouTube: \(v\) => youtubeTab\(v\)/);
  assert.match(read('../public/_headers'), /media-src 'self' blob:/);
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(js));
});

test('v5.2: hand-edit routes need a device token and the dashboard buttons are allowed tools', async () => {
  const e = env();
  for (const p of ['/yt/raw?video_id=dQw4w9WgXcQ', '/yt/channel-raw']) assert.equal((await appRoutes.request(p, {}, e)).status, 401);
  for (const n of ['youtube_update', 'youtube_playlist_create', 'youtube_playlist_remove', 'youtube_channel_update']) assert.ok(YT_ACT_TOOLS.has(n), n);
  assert.equal(getTool('youtube_update')!.schema.description!.maxLen, 5000);
});

test('v5.2: dashboard upload needs confirm, a future schedule time, and opens a private scheduled session', async () => {
  const { D1 } = makeDb();
  const e = makeEnv(D1, { GOOGLE_CLIENT_ID: 'i', GOOGLE_CLIENT_SECRET: 's', TOKEN_ENC_KEY: Buffer.alloc(32, 7).toString('base64') } as any);
  const tok = (await redeemPairCode(e, await createPairCode(e), 'test'))!;
  const base = { confirm: true, title: 'Naya', privacy: 'public', size: 1000, mime: 'video/mp4' };
  const post = (body: unknown) => appRoutes.request('/yt/upload-start', { method: 'POST', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify(body) }, e);
  for (const bad of [{ ...base, confirm: false }, { ...base, title: '' }, { ...base, size: 0 }, { ...base, mime: 'text/html' }, { ...base, publish_at: '2020-01-01T00:00:00+05:30' }]) assert.equal((await post(bad)).status, 400);
  assert.equal((await post({ ...base, locked: true })).status, 403);
  const { encrypt } = await import('../src/security/crypto.ts');
  const { setSetting } = await import('../src/db.ts');
  await setSetting(e, 'g_refresh', await encrypt(e.TOKEN_ENC_KEY!, 'r'));
  const real = globalThis.fetch;
  let sent: any = null, origin = '';
  globalThis.fetch = (async (u: any, init?: any) => {
    if (String(u).includes('oauth2')) return new Response('{"access_token":"a","expires_in":3600}');
    sent = JSON.parse(init.body); origin = init.headers.origin;
    return new Response('', { headers: { location: 'https://upload.test/session' } });
  }) as typeof fetch;
  try {
    const res = await post({ ...base, publish_at: new Date(Date.now() + 3_600_000).toISOString() });
    assert.equal(res.status, 200, await res.clone().text());
    assert.equal(((await res.json()) as any).url, 'https://upload.test/session');
    assert.equal(sent.status.privacyStatus, 'private');
    assert.ok(sent.status.publishAt);
    assert.equal(origin, 'http://localhost');
  } finally { globalThis.fetch = real; }
});
