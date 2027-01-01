// v5.17 Instagram tab. Meta's Graph API is stubbed: nothing here talks to a real account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { getTool } from '../src/tools/registry.ts'; // first: it loads the tool graph in the right order
import { appRoutes } from '../src/app/routes.ts';
import { createPairCode, redeemPairCode } from '../src/app/devices.ts';
import { igTools, igToolNames, parseWhen, splitUrls } from '../src/tools/instagram.ts';
import { IG_TOOL_NAMES } from '../src/brain/router.ts';
import { AUTO_OK, UNTRUSTED_SOURCES } from '../src/app/autopilot.ts';
import { disconnect, finishConnect, igOauthReady, igStatus, refreshTokenIfDue, saveToken, startConnect } from '../src/instagram/client.ts';
import { captionProblem, igTime, isCommentId, postProblem, validMediaUrl, igCacheClear, igMedia } from '../src/instagram/api.ts';
import { cancelPost, getPost, listPosts, queuePost, advancePost, postNow, markStuckPublishing } from '../src/instagram/posts.ts';
import { addRule, fillReply, looksSpam, matchRule, runAutoReply, setAuto } from '../src/instagram/auto.ts';
import { igTick } from '../src/instagram/tick.ts';
import { friendlyError } from '../src/tools/errors.ts';
import { IgError, IgNotConnected } from '../src/instagram/client.ts';
import { getSetting, setSetting } from '../src/db.ts';

const KEY = Buffer.alloc(32, 7).toString('base64');
const TOKEN = 'IGAAtesttokentesttokentesttoken1234567890';
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const IG = 'https://graph.instagram.com';

async function setup(extra: Record<string, unknown> = {}) {
  const { D1, db } = makeDb();
  const env = makeEnv(D1, { TOKEN_ENC_KEY: KEY, META_APP_ID: '111', META_APP_SECRET: 'sec', ...extra } as any);
  await setSetting(env, 'quiet_start', 'off');
  igCacheClear(env);
  return { env, db };
}
const me = { data: [{ user_id: '17841400000000001', username: 'boss_insta' }] };
async function connected(routes: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const s = await setup(extra);
  const f = stubFetch({ [`${IG}/v27.0/me?`]: me, ...routes });
  await saveToken(s.env, TOKEN, 5_000_000);
  return { ...s, f };
}

test('instagram: small pure helpers (time, links, comment ids, captions, post rules)', () => {
  const now = Date.parse('2026-12-19T10:00:00Z');
  assert.equal(parseWhen('', now), now);
  assert.equal(parseWhen('abhi', now), now);
  assert.equal(parseWhen('2026-12-25 18:30', now), Date.parse('2026-12-25T18:30:00+05:30'));
  assert.equal(parseWhen('2026-12-25T18:30:00Z', now), Date.parse('2026-12-25T18:30:00Z'));
  assert.throws(() => parseWhen('kal subah', now), /Samay/);
  assert.throws(() => parseWhen('2026-12-01 10:00', now), /beet/);
  assert.deepEqual(splitUrls('https://a.com/1.jpg, https://a.com/2.jpg\nhttps://a.com/3.jpg'), ['https://a.com/1.jpg', 'https://a.com/2.jpg', 'https://a.com/3.jpg']);
  assert.equal(igTime('2026-01-01T10:00:00+0000'), Date.parse('2026-01-01T10:00:00Z'));
  assert.ok(isCommentId('17900000000000001') && isCommentId('17900000000_17900000001') && !isCommentId('abc') && !isCommentId('1/../me'));
  assert.ok(validMediaUrl('https://cdn.site.com/a.jpg'));
  for (const bad of ['http://a.com/a.jpg', 'https://127.0.0.1/a.jpg', 'https://localhost/a.jpg', 'https://user:pw@a.com/a.jpg', 'https://nodot/a.jpg', 'https://a.local/x.jpg']) assert.ok(!validMediaUrl(bad), bad);
  assert.match(captionProblem('x'.repeat(2201))!, /2200/);
  assert.match(captionProblem(Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' '))!, /30/);
  assert.equal(captionProblem('mast #post'), null);
  const img = 'https://a.com/p.jpg', vid = 'https://a.com/v.mp4';
  assert.equal(postProblem('image', [img], 'hi'), null);
  assert.equal(postProblem('reel', [vid], 'hi'), null);
  assert.match(postProblem('reel', [img], '')!, /video/);
  assert.match(postProblem('image', [vid], '')!, /Reel/);
  assert.match(postProblem('carousel', [img], '')!, /2 se 10/);
  assert.equal(postProblem('carousel', [img, vid], ''), null);
  assert.match(postProblem('image', [], '')!, /link/);
  assert.match(postProblem('video', [img], '')!, /type/);
});

test('instagram: reply rules match whole short words, pick one version, and spam is only a few fixed patterns', () => {
  const rules = [{ id: 1, words: 'price, rate, kitne ka', reply: 'Hi {name}! DM mein bhej diya | Thanks {name}', active: 1, hits: 0 }, { id: 2, words: 'off', reply: 'x', active: 0, hits: 0 }];
  assert.equal(matchRule('Bhai PRICE kya hai?', rules)?.id, 1);
  assert.equal(matchRule('Is ka rate batao', rules)?.id, 1);
  assert.equal(matchRule('kitne ka hai', rules)?.id, 1);
  assert.equal(matchRule('beautiful', rules), null);
  assert.equal(matchRule('off', rules), null, 'inactive rule');
  assert.equal(matchRule('kuch bhi', [{ ...rules[0], words: '*' }])?.id, 1);
  assert.equal(matchRule('profit', [{ ...rules[0], words: 'fit' }]), null, '3 letter words must be whole words');
  assert.equal(fillReply('Hi {name}! a | Thanks {name}', 'riya', () => 0), 'Hi @riya! a');
  assert.equal(fillReply('Hi {name}! a | Thanks {name}', 'riya', () => 0.99), 'Thanks @riya');
  for (const t of ['check https://x.com', 'DM me now', 'earn money fast', 'crypto trading signals', 'f4f', 'you have won', 'visit shop.xyz']) assert.ok(looksSpam(t), t);
  for (const t of ['mast video', 'kitna sundar', 'price kya hai']) assert.ok(!looksSpam(t), t);
});

test('instagram: login link has the right Instagram parameters, state is single use, and only the encrypted token is stored', async () => {
  const { env } = await setup();
  assert.ok(igOauthReady(env));
  assert.ok(!igOauthReady(makeEnv(env.DB, { TOKEN_ENC_KEY: KEY } as any)));
  const u = new URL(await startConnect(env));
  assert.equal(u.origin + u.pathname, 'https://www.instagram.com/oauth/authorize');
  assert.equal(u.searchParams.get('client_id'), '111');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://k.test/oauth/instagram/callback');
  assert.equal(u.searchParams.get('response_type'), 'code');
  for (const s of ['instagram_business_basic', 'instagram_business_content_publish', 'instagram_business_manage_comments', 'instagram_business_manage_insights']) assert.ok(u.searchParams.get('scope')!.includes(s), s);
  const state = u.searchParams.get('state')!;
  assert.ok(state.length >= 20);

  const f = stubFetch({
    'api.instagram.com/oauth/access_token': { data: [{ access_token: 'SHORTtokenSHORTtokenSHORTtoken', user_id: 17841400000000001, permissions: 'x' }] },
    [`${IG}/access_token`]: { access_token: TOKEN, token_type: 'bearer', expires_in: 5183944 },
    [`${IG}/v27.0/me?`]: me,
  });
  try {
    assert.equal(await finishConnect(env, 'CODE#_', 'wrong-state'), false);
    assert.equal(await finishConnect(env, 'CODE', state), false, 'the state is used up even by a failed try');
    const state2 = new URL(await startConnect(env)).searchParams.get('state')!;
    assert.equal(await finishConnect(env, 'CODE#_', state2), true);
    const ex = f.calls.find((c) => c.includes(`${IG}/access_token`))!;
    assert.match(ex, /grant_type=ig_exchange_token/); assert.match(ex, /client_secret=sec/);
    const st = await igStatus(env);
    assert.equal(st.connected, true); assert.equal(st.username, 'boss_insta'); assert.equal(st.user, '17841400000000001');
    assert.ok(st.exp > Date.now() + 50 * 86_400_000, '60 day token');
    const stored = (await getSetting(env, 'ig_token'))!;
    assert.ok(stored && !stored.includes(TOKEN) && !stored.includes('IGAA'), 'token is encrypted');
    assert.equal(await finishConnect(env, 'CODE', state2), false, 'cannot be used twice');
    await disconnect(env);
    const after = await igStatus(env);
    assert.equal(after.connected, false); assert.equal(await getSetting(env, 'ig_token'), '');
  } finally { f.restore(); }
});

test('instagram: pasted token is checked with Meta first; no professional account or a bad format is refused and nothing is kept', async () => {
  const { env } = await setup();
  const f = stubFetch({ [`${IG}/v27.0/me?`]: { error: { message: 'Invalid OAuth access token', code: 190 } } });
  try {
    await assert.rejects(saveToken(env, 'short'), /format/);
    await assert.rejects(saveToken(env, TOKEN), (e: any) => e instanceof IgError);
    assert.equal((await igStatus(env)).connected, false);
  } finally { f.restore(); }
  const f2 = stubFetch({ [`${IG}/v27.0/me?`]: { data: [{ username: 'x' }] } });
  try { await assert.rejects(saveToken(env, TOKEN), /professional/); assert.equal(await getSetting(env, 'ig_token'), null); } finally { f2.restore(); }
});

test('instagram: an expired token (error 190) marks the login bad once and tells Boss', async () => {
  const { env, f } = await connected({ [`${IG}/v27.0/17841400000000001?`]: { error: { message: 'expired', code: 190 } } });
  try {
    const { igProfile } = await import('../src/instagram/api.ts');
    await assert.rejects(igProfile(env), (e: any) => e instanceof IgNotConnected);
    const st = await igStatus(env);
    assert.equal(st.connected, false); assert.equal(st.bad, true);
    assert.ok(f.sent.some((m) => /Instagram ka login expire/.test(m.text)));
    assert.match(friendlyError(new IgNotConnected())!, /Instagram/);
    assert.equal(friendlyError(new IgError('plain', 400)), 'plain');
  } finally { f.restore(); }
});

test('instagram: token refresh only when due, at most every 2 days, and a failed refresh keeps the old token', async () => {
  const { env, f } = await connected();
  try {
    assert.equal(await refreshTokenIfDue(env), false, '5,000,000 s = 58 days left: not due');
    await setSetting(env, 'ig_exp', String(Date.now() + 5 * 86_400_000));
    f.restore();
    const g = stubFetch({ 'refresh_access_token': { access_token: 'NEWtokenNEWtokenNEWtokenNEW12345', token_type: 'bearer', expires_in: 5184000 } });
    try {
      assert.equal(await refreshTokenIfDue(env), true);
      assert.ok(g.calls[0].includes('grant_type=ig_refresh_token'));
      assert.ok((await igStatus(env)).exp > Date.now() + 59 * 86_400_000);
      assert.equal(await refreshTokenIfDue(env), false);
    } finally { g.restore(); }
    await setSetting(env, 'ig_exp', String(Date.now() + 2 * 86_400_000)); await setSetting(env, 'ig_refresh_at', '');
    const bad = stubFetch({ 'refresh_access_token': new Response('{"error":{"code":10}}', { status: 400 }) });
    try { const before = await getSetting(env, 'ig_token'); assert.equal(await refreshTokenIfDue(env), false); assert.equal(await getSetting(env, 'ig_token'), before); } finally { bad.restore(); }
  } finally { f.restore(); }
});

test('instagram: a post moves queued -> creating -> processing -> published, and a second run cannot publish it twice', async () => {
  let published = 0;
  const { env, f } = await connected({
    [`${IG}/v27.0/17841400000000001/media_publish`]: () => { published++; return { id: '1799' }; },
    [`${IG}/v27.0/17841400000000001/media`]: { id: 'C1' },
    [`${IG}/v27.0/C1?`]: { status_code: 'FINISHED', status: 'ok' },
    [`${IG}/v27.0/1799?`]: { permalink: 'https://www.instagram.com/p/abc/' },
  });
  try {
    const id = await queuePost(env, { kind: 'image', urls: ['https://a.com/p.jpg'], caption: 'Mast #post' });
    const p0 = (await getPost(env, id))!;
    assert.equal(p0.status, 'queued');
    assert.equal(await advancePost(env, p0), 'processing');
    const p1 = (await getPost(env, id))!;
    assert.equal(p1.status, 'processing'); assert.equal(p1.container, 'C1');
    // two overlapping cron runs both see "processing": only one may publish
    const [a, b] = await Promise.all([advancePost(env, p1), advancePost(env, p1)]);
    assert.equal(published, 1, `published ${published} times (${a}, ${b})`);
    const done = (await getPost(env, id))!;
    assert.equal(done.status, 'published'); assert.equal(done.permalink, 'https://www.instagram.com/p/abc/');
    assert.ok(f.sent.some((m) => /post live ho gayi/.test(m.text)));
    assert.equal(await advancePost(env, done), 'skipped');
    assert.equal(await cancelPost(env, id), false, 'cannot cancel a finished post');
  } finally { f.restore(); }
});

test('instagram: scheduled posts wait for their time, can be cancelled, bad input is refused, and a failed publish is never retried', async () => {
  const { env, f } = await connected({
    [`${IG}/v27.0/17841400000000001/media_publish`]: new Response('{"error":{"message":"boom","code":1}}', { status: 500 }),
    [`${IG}/v27.0/17841400000000001/media`]: { id: 'C2' },
    [`${IG}/v27.0/C2?`]: { status_code: 'FINISHED' },
  });
  try {
    const later = Date.now() + 3_600_000;
    const id = await queuePost(env, { kind: 'reel', urls: ['https://a.com/v.mp4'], caption: '', runAt: later });
    assert.equal(await advancePost(env, (await getPost(env, id))!), 'skipped', 'not due yet');
    assert.equal(await cancelPost(env, id), true);
    assert.equal((await getPost(env, id))!.status, 'cancelled');
    await assert.rejects(queuePost(env, { kind: 'reel', urls: ['https://a.com/p.jpg'], caption: '' }), /video/);
    await assert.rejects(queuePost(env, { kind: 'image', urls: ['https://a.com/p.jpg'], caption: '', runAt: Date.now() + 70 * 86_400_000 }), /60 din/);

    const id2 = await queuePost(env, { kind: 'image', urls: ['https://a.com/p.jpg'], caption: 'x' });
    assert.equal((await postNow(env, id2, 1))!.status, 'processing', 'images/videos may need a later cron tick');
    await advancePost(env, (await getPost(env, id2))!);
    const p = (await getPost(env, id2))!;
    assert.equal(p.status, 'failed'); assert.match(p.error ?? '', /check karo/);
    const calls = f.calls.filter((c) => c.includes('/media_publish')).length;
    await advancePost(env, (await getPost(env, id2))!);
    assert.equal(f.calls.filter((c) => c.includes('/media_publish')).length, calls, 'no second publish');
    assert.equal((await listPosts(env)).length, 2);

    // a publish that started and never reported back is marked failed after 15 minutes, never guessed
    await env.DB.prepare("INSERT INTO ig_posts(kind,urls,caption,share_to_feed,run_at,status,created_at,updated_at) VALUES('image','[]','',1,1,'publishing',1,1)").run();
    assert.equal(await markStuckPublishing(env), 1);
  } finally { f.restore(); }
});

test('instagram: auto-reply answers each NEW matching comment once, skips own and old comments, respects the daily cap, hides spam only when asked', async () => {
  const now = Date.now(), iso = (ms: number) => new Date(ms).toISOString().replace('Z', '+0000');
  const comments = [
    { id: '17900000000001001', text: 'price kya hai?', username: 'riya', timestamp: iso(now + 1000) },
    { id: '17900000000001002', text: 'price?', username: 'boss_insta', timestamp: iso(now + 2000) },
    { id: '17900000000001003', text: 'old price comment', username: 'old', timestamp: iso(now - 86_400_000) },
    { id: '17900000000001004', text: 'nice video', username: 'sam', timestamp: iso(now + 3000) },
    { id: '17900000000001005', text: 'DM me for earn money https://spam.xyz', username: 'bot', timestamp: iso(now + 4000) },
    { id: '17900000000001006', text: 'rate batao', username: 'amit', timestamp: iso(now + 5000), replies: { data: [{ id: 'r', username: 'boss_insta' }] } },
  ];
  const replies: string[] = [], hidden: string[] = [];
  const { env, f } = await connected({
    [`${IG}/v27.0/17841400000000001/media?`]: { data: [{ id: '17900000000009001', comments_count: 6 }] },
    [`${IG}/v27.0/17900000000009001/comments?`]: { data: comments },
    '/replies': (u: string) => { replies.push(u); return { id: 'x' }; },
    [`${IG}/v27.0/17900000000001005`]: (u: string) => { hidden.push(u); return { success: true }; },
  });
  try {
    await addRule(env, 'price, rate', 'Hi {name}! DM mein bhej diya');
    await setAuto(env, 'reply', true);
    await setSetting(env, 'ig_auto_since', String(now));
    const r = await runAutoReply(env, 'boss_insta', now + 10_000, true);
    assert.equal(r.replied, 1, 'only riya: own comment, old comment, no-match and already-replied are skipped');
    assert.equal(r.hidden, 0, 'hide switch is off');
    const r2 = await runAutoReply(env, 'boss_insta', now + 20_000, true);
    assert.equal(r2.replied, 0, 'never twice');

    await setAuto(env, 'hide', true);
    await env.DB.prepare('DELETE FROM ig_comment_seen WHERE id=?').bind('17900000000001005').run();
    const r3 = await runAutoReply(env, 'boss_insta', now + 30_000, true);
    assert.equal(r3.hidden, 1);
    assert.equal(hidden.length, 1);
    assert.equal(replies.length, 1);
    assert.match(decodeURIComponent(replies[0]), /\/17900000000001001\/replies/);
    // without force the 15 minute gap applies
    assert.deepEqual(await runAutoReply(env, 'boss_insta', now + 40_000), { replied: 0, hidden: 0, checked: 0 });
  } finally { f.restore(); }
});

test('instagram: turning a switch on starts "from now" so old comments are never answered in a burst', async () => {
  const { env } = await setup();
  await setAuto(env, 'reply', true);
  const since = Number(await getSetting(env, 'ig_auto_since'));
  assert.ok(Math.abs(since - Date.now()) < 5000);
  await setSetting(env, 'ig_auto_since', '5');
  await setAuto(env, 'hide', true); // the other switch was already on: the start time must not move
  assert.equal(await getSetting(env, 'ig_auto_since'), '5');
});

test('instagram: the cron tick costs nothing when not connected and sends the Monday report once', async () => {
  const { env } = await setup();
  const f = stubFetch({});
  try {
    await igTick(env);
    assert.deepEqual(f.calls, []);
  } finally { f.restore(); }

  const c = await connected({
    [`${IG}/v27.0/17841400000000001?`]: { id: '1', username: 'boss_insta', followers_count: 1200, follows_count: 10, media_count: 30 },
    [`${IG}/v27.0/17841400000000001/insights`]: { data: [{ name: 'reach', total_value: { value: 500 } }] },
    [`${IG}/v27.0/17841400000000001/media?`]: { data: [] },
  });
  try {
    const monday = Date.parse('2026-12-21T09:10:00+05:30'); // a Monday
    await igTick(c.env, monday);
    assert.ok(c.f.sent.some((m) => /hafta report/.test(m.text) && /1,200/.test(m.text)), c.f.sent.map((m) => m.text).join('|'));
    const n = c.f.sent.length;
    await igTick(c.env, monday + 60_000);
    assert.equal(c.f.sent.length, n, 'once per Monday');
    await igTick(c.env, Date.parse('2026-12-22T09:10:00+05:30'));
    assert.equal(c.f.sent.length, n, 'not on Tuesday');
  } finally { c.f.restore(); }
});

test('instagram tools: right trust levels, nothing public runs in Autopilot, stranger comments taint the turn, router and registry agree', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-30T11:30:00+05:30') }); // the dates in this test are fixed
  const lv = Object.fromEntries(igTools.map((t) => [t.name, t.level]));
  assert.deepEqual(lv, { instagram_stats: 'L0', instagram_comments: 'L0', instagram_caption: 'L1', instagram_post: 'L2', instagram_reply: 'L2', instagram_comment_hide: 'L2' });
  assert.deepEqual([...IG_TOOL_NAMES].sort(), [...igToolNames].sort());
  for (const n of igToolNames) { assert.ok(getTool(n), n); assert.ok(!AUTO_OK.has(n), n); }
  assert.ok(UNTRUSTED_SOURCES.has('instagram_comments'));

  const { env, f } = await connected();
  try {
    const post = getTool('instagram_post')!;
    const prev = await post.preview!(env, { kind: 'image', urls: 'https://a.com/p.jpg', caption: 'Mast din #life', when: '2026-12-25 18:30' });
    assert.match(prev, /IMAGE schedule: .*IST/); assert.match(prev, /Mast din #life/); assert.match(prev, /sabko dikhegi/);
    assert.match(await post.preview!(env, { kind: 'image', urls: 'https://a.com/p.jpg', caption: 'x' }), /ABHI POST/);
    await assert.rejects(post.preview!(env, { kind: 'reel', urls: 'https://a.com/p.jpg', caption: '' }), /video/);
    await assert.rejects(post.preview!(env, { kind: 'image', urls: 'http://a.com/p.jpg', caption: '' }), /https/);
    await assert.rejects(getTool('instagram_reply')!.preview!(env, { comment_id: '../me', text: 'x' }), /galat/);
    await assert.rejects(getTool('instagram_comment_hide')!.preview!(env, { comment_id: '17900000000001001', action: 'delete' }), /hide ya show/);
  } finally { f.restore(); }
  // not connected: a clear refusal, not a crash
  const s = await setup();
  await assert.rejects(getTool('instagram_stats')!.run(s.env, {}), /Instagram jodi nahi/);
});

test('instagram routes: need a device token, an unlocked phone and Boss\'s own confirm; a comment id cannot be used as a path', async () => {
  const { env, f } = await connected({
    [`${IG}/v27.0/17841400000000001/media`]: { id: 'C9' }, [`${IG}/v27.0/C9?`]: { status_code: 'IN_PROGRESS' },
  });
  try {
    const tok = (await redeemPairCode(env, await createPairCode(env), 'test'))!;
    const post = (path: string, body: unknown, auth = tok) => appRoutes.request(path, { method: 'POST', headers: { authorization: 'Bearer ' + auth, 'content-type': 'application/json' }, body: JSON.stringify(body) }, env);
    const get = (path: string, auth = tok) => appRoutes.request(path, { headers: { authorization: 'Bearer ' + auth } }, env);
    assert.equal((await get('/ig/status', 'galat')).status, 401);
    const st = await (await get('/ig/status')).json() as any;
    assert.equal(st.connected, true); assert.equal(st.oauth, true); assert.ok(!JSON.stringify(st).includes(TOKEN));
    assert.equal((await get('/ig/comments?media_id=1&locked=1')).status, 403);
    assert.equal((await get('/ig/comments?media_id=../me')).status, 400);
    assert.equal((await post('/ig/post', { kind: 'image', urls: 'https://a.com/p.jpg', locked: true, confirm: true })).status, 403);
    assert.equal((await post('/ig/post', { kind: 'image', urls: 'https://a.com/p.jpg' })).status, 400, 'no confirm');
    assert.equal((await post('/ig/post', { kind: 'image', urls: 'http://bad', confirm: true })).status, 422);
    assert.equal((await post('/ig/comment-act', { comment_id: '17900000000001001', action: 'delete' })).status, 400, 'no confirm');
    assert.equal((await post('/ig/comment-act', { comment_id: '../me', action: 'delete', confirm: true })).status, 400);
    assert.equal((await post('/ig/comment-act', { comment_id: '17900000000001001', action: 'reply', text: '', confirm: true })).status, 400);
    assert.equal((await post('/ig/token', { token: 'x', locked: true })).status, 403);
    const sched = await (await post('/ig/post', { kind: 'image', urls: 'https://a.com/p.jpg', caption: 'later', when: new Date(Date.now() + 3 * 3_600_000).toISOString(), confirm: true })).json() as any;
    assert.equal(sched.ok, true); assert.equal(sched.status, 'queued');
    const q = await (await get('/ig/posts')).json() as any;
    assert.equal(q.items.length, 1);
    assert.equal((await post('/ig/post-cancel', { id: q.items[0].id })).status, 200);
    assert.equal((await post('/ig/post-cancel', { id: q.items[0].id })).status, 409);
    await setSetting(env, 'stop', '1');
    assert.equal((await post('/ig/post', { kind: 'image', urls: 'https://a.com/p.jpg', confirm: true })).status, 409, 'STOP mode');
    assert.equal((await post('/ig/auto-run', {})).status, 409);
    await setSetting(env, 'stop', '0');
    const rule = await (await post('/ig/rule-add', { words: 'price', reply: 'Hi {name}' })).json() as any;
    assert.equal(rule.ok, true);
    assert.equal((await post('/ig/rule-add', { words: '', reply: 'x' })).status, 422);
    const auto = await (await get('/ig/auto')).json() as any;
    assert.equal(auto.rules.length, 1); assert.equal(auto.cap, 30);
    assert.equal((await post('/ig/rule-act', { id: rule.id, action: 'delete' })).status, 200);
    assert.equal((await post('/ig/rule-act', { id: 'x', action: 'delete' })).status, 400);
  } finally { f.restore(); }
});

test('instagram: the Instagram callback and Telegram command exist, the tab is wired in, and the page writes strangers\' text only as text', () => {
  const idx = read('../src/index.ts');
  assert.match(idx, /\/oauth\/instagram\/callback/);
  assert.match(read('../src/telegram.ts'), /\/connect_instagram/);
  const html = read('../public/dashboard/index.html'), js = read('../public/dashboard/instagram.js');
  assert.ok(html.indexOf('instagram.js') > html.indexOf('"youtube.js"') && html.indexOf('instagram.js') < html.indexOf('"dash.js"'));
  assert.match(read('../public/dashboard/sw.js'), /instagram\.js/);
  assert.match(read('../public/dashboard/dash.js'), /Instagram: \(v\) => instagramTab\(v\)/);
  assert.match(read('../public/dashboard/dash.js'), /\['Instagram', 'camera', 'Instagram'\]/);
  assert.match(read('../public/_headers'), /img-src 'self' data: blob: https:\/\/\*\.cdninstagram\.com/);
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write|eval\(/.test(js));
  // every icon the tab uses exists in dash.js
  const icons = new Set([...read('../public/dashboard/dash.js').match(/const ICONS = \{([\s\S]*?)\n\};/)![1].matchAll(/^\s*([a-z0-9_]+):\s*'/gm)].map((m) => m[1]));
  const used = [...js.matchAll(/(?:igButton|btn)\([^\n]*?'(?:pri|ghost|)',\s*'([a-z]+)'\)/g)].map((m) => m[1]).concat([...js.matchAll(/card\('([a-z]+)'/g)].map((m) => m[1]));
  for (const u of used) assert.ok(icons.has(u), `icon ${u}`);
  assert.match(read('../schema.sql'), /CREATE TABLE IF NOT EXISTS ig_posts/);
});

test('instagram: a Unified Login token (EAA...) uses graph.facebook.com with the pasted account id, and later calls use that host', async () => {
  const { env } = await setup();
  const FB = 'https://graph.facebook.com';
  const f = stubFetch({
    [`${FB}/v27.0/17841456032677731?`]: { id: '17841456032677731', username: 'scaleara' },
    [`${FB}/v27.0/17841456032677731/media?`]: { data: [] },
  });
  try {
    await assert.rejects(saveToken(env, 'EAAtesttokentesttokentesttoken1234567890'), /account ID/); // no id and no linked Page
    const acc = await saveToken(env, 'EAAtesttokentesttokentesttoken1234567890', 0, '17841456032677731');
    assert.equal(acc.username, 'scaleara');
    assert.equal(await getSetting(env, 'ig_host'), 'fb');
    assert.equal(await refreshTokenIfDue(env), false);
    assert.deepEqual(await igMedia(env), []);
    assert.ok(f.calls.some((u: string) => u.startsWith(`${FB}/v27.0/17841456032677731/media?`)));
  } finally { f.restore(); }
});
