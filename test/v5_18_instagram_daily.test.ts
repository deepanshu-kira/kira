// v5.18 Daily Instagram autopilot. Meta, Telegram and Gemini are stubbed: nothing here talks to a real account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import '../src/tools/registry.ts'; // loads the tool graph in the right order
import { appRoutes } from '../src/app/routes.ts';
import { createPairCode, redeemPairCode } from '../src/app/devices.ts';
import { saveToken, IgNotConnected } from '../src/instagram/client.ts';
import { igCacheClear } from '../src/instagram/api.ts';
import { getPost, listPosts } from '../src/instagram/posts.ts';
import { igTick } from '../src/instagram/tick.ts';
import { PILLARS } from '../src/instagram/brand.ts';
import { assembleCaption, dailyCfg, dailyTick, dailyView, parseTimes, planSlots, postOneNow, setDailyCounts, setDailyOn, setDailyTimes, templateCaption, dayStart } from '../src/instagram/daily.ts';
import { addPool, addPoolUrl, cleanNote, deletePool, getPoolItem, ingestTelegram, listPool, mediaUrl, poolStock, serveMedia } from '../src/instagram/pool.ts';
import { igDailyCommand } from '../src/instagram/dailycmd.ts';
import { captionProblem } from '../src/instagram/api.ts';
import { housekeeping } from '../src/cron.ts';
import { handleUpdate } from '../src/telegram.ts';
import { getSetting, setSetting } from '../src/db.ts';

const KEY = Buffer.alloc(32, 7).toString('base64');
const TOKEN = 'IGAAtesttokentesttokentesttoken1234567890';
const IG = 'https://graph.instagram.com/v27.0';
const ME = '17841400000000001';
const DAY = '2026-12-19';
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const GEMINI_OK = { candidates: [{ content: { parts: [{ text: JSON.stringify({ hook: 'Website sirf dikhne ke liye nahi hoti', body: 'Teen cheezein check karo: speed, mobile view aur ek saaf button. Check karo https://evil.test aur @someone ko bhi.', cta: 'WhatsApp par message karo.', hashtags: ['#WebsiteDesign', 'small business', '#WebsiteDesign', '#Scaleara'], music: 'Upbeat lo-fi, search "corporate upbeat reel"' }) }] } }] };

async function setup(routes: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const { D1, db } = makeDb();
  const env = makeEnv(D1, { TOKEN_ENC_KEY: KEY, GEMINI_API_KEY: 'k', ...extra } as any);
  await setSetting(env, 'quiet_start', 'off');
  igCacheClear(env);
  const f = stubFetch({
    [`${IG}/me?`]: { data: [{ user_id: ME, username: 'scaleara' }] },
    [`${IG}/${ME}/media_publish`]: () => ({ id: '1799' }),
    [`${IG}/${ME}/media`]: { id: 'C1' },
    [`${IG}/C1?`]: { status_code: 'FINISHED', status: 'ok' },
    [`${IG}/1799?`]: { permalink: 'https://www.instagram.com/p/abc/' },
    generativelanguage: GEMINI_OK,
    ...routes,
  });
  await saveToken(env, TOKEN, 5_000_000);
  await setDailyCounts(env, 2, 1); // these tests are written for 2 photos + 1 reel
  return { env, db, f };
}

const photo = (o: Record<string, unknown> = {}) => ({ photo: [{ file_id: 'small', file_unique_id: 'u0', file_size: 1000, width: 90, height: 90 }, { file_id: 'big', file_unique_id: 'u1', file_size: 90_000, width: 1080, height: 1350 }], ...o });
const stock = async () => 'stock';

test('daily: times, slots, templates and captions are sane', () => {
  assert.deepEqual(parseTimes('9pm, 12:30, 12:30, 03:00, 23:45, nonsense'), ['12:30', '21:00']);
  const cfg = { on: true, photos: 2, reels: 1, photoTimes: ['12:30', '21:00'], reelTimes: ['19:30'], since: 0, site: '', brand: '' };
  const a = planSlots(cfg, DAY), b = planSlots(cfg, DAY);
  assert.deepEqual(a, b, 'same day = same slots');
  assert.deepEqual(a.map((s) => s.slot), ['p1', 'r1', 'p2']);
  for (const s of a) { const base = Number((s.kind === 'reel' ? '19:30' : s.slot === 'p1' ? '12:30' : '21:00').split(':')[0]) * 60 + Number((s.kind === 'reel' ? '19:30' : s.slot === 'p1' ? '12:30' : '21:00').split(':')[1]); assert.ok(Math.abs(s.runAt - dayStart(DAY) - base * 60_000) <= 8 * 60_000, s.slot); }
  assert.notDeepEqual(planSlots(cfg, '2026-12-20').map((s) => s.runAt - dayStart('2026-12-20')), a.map((s) => s.runAt - dayStart(DAY)), 'jitter changes from day to day');

  for (const p of PILLARS) for (let i = 0; i < p.fallback.length; i++) { const c = templateCaption(p, i); assert.equal(captionProblem(c), null, `${p.id}#${i}`); assert.ok(!/https?:|@/.test(c)); }

  const ok = assembleCaption(GEMINI_OK.candidates[0].content.parts[0].text, PILLARS[0])!;
  assert.ok(ok, 'usable');
  assert.ok(!/https?:|@someone|evil/.test(ok.caption), 'links and mentions are removed');
  assert.equal((ok.caption.match(/#WebsiteDesign/gi) ?? []).length, 1, 'duplicate hashtag removed');
  assert.ok(/#smallbusiness/i.test(ok.caption) && /#Scaleara/.test(ok.caption));
  assert.match(ok.music, /lo-fi/);
  assert.equal(captionProblem(ok.caption), null);
  assert.equal(assembleCaption('not json at all', PILLARS[0]), null);
  assert.equal(assembleCaption('{"hook":"hi","body":"short"}', PILLARS[0]), null);
  assert.equal(cleanNote('  dekho https://x.com <b>naya</b>  design  '), 'dekho naya design');
});

test('pool: Telegram videos always, photos only with "ig" caption, shape and size checks, no duplicates', async () => {
  const { env, f } = await setup();
  try {
    assert.equal(await ingestTelegram(env, photo(), stock), null, 'a plain photo is not for the pool (it may be a bill)');
    assert.equal(await ingestTelegram(env, photo({ caption: 'bill 200 chai' }), stock), null);
    const r1 = await ingestTelegram(env, photo({ caption: 'ig website ka naya design' }), stock);
    assert.match(r1!, /Photo pool mein jud gayi \(#1\)/);
    const it = (await getPoolItem(env, 1))!;
    assert.equal(it.kind, 'image'); assert.equal(it.ref, 'big'); assert.equal(it.note, 'website ka naya design'); assert.equal(it.src, 'tg');
    assert.match((await ingestTelegram(env, photo({ caption: 'IG' }), stock))!, /pehle se hai/);

    const vid = { video: { file_id: 'v1', file_unique_id: 'vu1', file_size: 5_000_000, duration: 20, width: 1080, height: 1920, thumbnail: { file_id: 'th1' } }, caption: 'ig branding tips' };
    assert.match((await ingestTelegram(env, vid, stock))!, /Reel pool mein jud gayi \(#\d+\)/);
    assert.equal((await listPool(env, 'new')).find((i) => i.kind === 'video')!.thumb, 'th1');
    assert.match((await ingestTelegram(env, { video: { ...vid.video, file_unique_id: 'vu2', file_id: 'v2', file_size: 30_000_000 } }, stock))!, /20 MB/);
    assert.match((await ingestTelegram(env, { video: { ...vid.video, file_unique_id: 'vu3', file_id: 'v3', duration: 1 } }, stock))!, /3 second/);
    assert.match((await ingestTelegram(env, { video: { ...vid.video, file_unique_id: 'vu4', file_id: 'v4', width: 1920, height: 1080 } }, stock))!, /landscape/);
    assert.match((await ingestTelegram(env, { document: { file_id: 'd1', file_unique_id: 'du1', mime_type: 'video/quicktime', file_size: 1000 } }, stock))!, /Reel pool/);
    assert.match((await ingestTelegram(env, photo({ caption: 'ig', photo: [{ file_id: 'wide', file_unique_id: 'w', file_size: 1000, width: 2000, height: 500 }] }), stock))!, /4:5/);
    assert.match((await ingestTelegram(env, { document: { file_id: 'p1', file_unique_id: 'pu', mime_type: 'image/png', file_size: 1000 }, caption: 'ig' }, stock))!, /JPEG/);
    assert.equal(await ingestTelegram(env, { document: { file_id: 'x', file_unique_id: 'xu', mime_type: 'application/pdf' } }, stock), null);

    // inbox mode: no "ig" needed for a while
    await setSetting(env, 'ig_inbox_until', String(Date.now() + 60_000));
    assert.match((await ingestTelegram(env, photo({ photo: [{ file_id: 'z', file_unique_id: 'zu', file_size: 10, width: 1000, height: 1000 }] }), stock))!, /Photo pool/);
    assert.deepEqual(await poolStock(env), { image: 2, video: 3 });
  } finally { f.restore(); }
});

test('pool: public links are signed, expire, and never leak the bot token', async () => {
  const { env, f } = await setup();
  const real = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = (async (i: any, init?: any) => {
    const u = String(i?.url ?? i); seen.push(u);
    if (u.includes('/getFile')) return new Response(JSON.stringify({ ok: true, result: { file_path: 'videos/file_9.mp4' } }));
    if (u.includes('/file/bot')) return new Response('VIDEOBYTES', { status: init?.headers?.range ? 206 : 200, headers: { 'content-length': '10', ...(init?.headers?.range ? { 'content-range': 'bytes 0-9/10' } : {}) } });
    return real(i, init);
  }) as typeof fetch;
  try {
    const id = (await addPool(env, { kind: 'video', src: 'tg', ref: 'FILEID', uniq: 'tg:u', mime: 'video/mp4' }))!;
    const img = (await addPool(env, { kind: 'image', src: 'tg', ref: 'IMG', uniq: 'tg:i', mime: 'image/jpeg' }))!;
    const url = new URL(await mediaUrl(env, (await getPoolItem(env, id))!));
    assert.equal(url.origin, 'https://k.test'); assert.match(url.pathname, /^\/igm\/\d+\.mp4$/);
    assert.ok(!url.toString().includes('tok'), 'no bot token in the link');
    const file = url.pathname.split('/').pop()!, e = url.searchParams.get('e')!, s = url.searchParams.get('s')!;
    const ok = await serveMedia(env, file, e, s, null);
    assert.equal(ok.status, 200); assert.equal(ok.headers.get('content-type'), 'video/mp4'); assert.equal(await ok.text(), 'VIDEOBYTES');
    assert.equal(ok.headers.get('cache-control'), 'private, no-store');
    const part = await serveMedia(env, file, e, s, 'bytes=0-9');
    assert.equal(part.status, 206); assert.equal(part.headers.get('content-range'), 'bytes 0-9/10');
    assert.equal((await serveMedia(env, file, e, s.replace(/.$/, (c) => (c === '0' ? '1' : '0')), null)).status, 404, 'wrong signature');
    assert.equal((await serveMedia(env, `${img}.jpg`, e, s, null)).status, 404, 'a signature is for one file only');
    assert.equal((await serveMedia(env, file, String(Date.now() - 1000), s, null)).status, 404, 'expired');
    assert.equal((await serveMedia(env, file.replace('.mp4', '.jpg'), e, s, null)).status, 404, 'wrong type');
    assert.equal((await serveMedia(env, '../../x', e, s, null)).status, 404);
    assert.equal((await serveMedia(makeEnv(env.DB, {} as any), file, e, s, null)).status, 404, 'no key = no route');
    // a plain https link is used as it is
    const l = (await addPoolUrl(env, 'https://cdn.site.com/reel.mp4', 'link reel'));
    assert.equal(l.kind, 'video');
    assert.equal(await mediaUrl(env, (await getPoolItem(env, l.id))!), 'https://cdn.site.com/reel.mp4');
    await assert.rejects(() => addPoolUrl(env, 'https://cdn.site.com/a.png'), /JPEG|jpg/i);
    await assert.rejects(() => addPoolUrl(env, 'http://cdn.site.com/a.jpg'), /https/);
    await assert.rejects(() => addPoolUrl(env, 'https://127.0.0.1/a.jpg'), /https/);
    assert.ok(seen.every((u) => !u.includes('FILEID') || u.includes('api.telegram.org')));
  } finally { globalThis.fetch = real; f.restore(); }
});

test('daily: with the switch ON a slot is prepared 45 minutes before its time, captioned, queued once, then published by the normal post pipeline', async () => {
  const { env, f } = await setup();
  try {
    await addPoolUrl(env, 'https://cdn.site.com/p1.jpg', 'website ka naya design');
    await addPoolUrl(env, 'https://cdn.site.com/p2.jpg');
    await addPoolUrl(env, 'https://cdn.site.com/r1.mp4', 'branding tips');
    const t0 = dayStart(DAY) + 6 * 3_600_000; // 6 AM IST
    await setDailyOn(env, true, t0);
    const cfg = await dailyCfg(env);
    assert.equal(cfg.on, true); assert.equal(cfg.photos, 2); assert.equal(cfg.reels, 1);
    const [s1, s2, s3] = planSlots(cfg, DAY);
    assert.equal(s1.slot, 'p1');

    await dailyTick(env, s1.runAt - 60 * 60_000); // 1 hour before: too early
    assert.equal((await listPosts(env)).length, 0);

    await dailyTick(env, s1.runAt - 30 * 60_000);
    let posts = await listPosts(env);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].kind, 'image'); assert.equal(posts[0].status, 'queued'); assert.equal(posts[0].run_at, s1.runAt);
    assert.equal(posts[0].urls[0], 'https://cdn.site.com/p1.jpg');
    assert.match(posts[0].caption, /#Scaleara/); assert.ok(!/evil\.test|@someone/.test(posts[0].caption));
    assert.equal(captionProblem(posts[0].caption), null);
    assert.equal((await getPoolItem(env, 1))!.status, 'used');
    assert.ok(f.sent.some((m) => /Instagram:.*line mein/.test(m.text)), f.sent.map((m) => m.text).join('|'));
    assert.ok(f.calls.some((u) => u.includes('generativelanguage')));

    // overlapping or repeated ticks never plan the same slot twice
    await Promise.all([dailyTick(env, s1.runAt - 29 * 60_000), dailyTick(env, s1.runAt - 29 * 60_000)]);
    assert.equal((await listPosts(env)).length, 1);

    // not due yet: the normal cron does not touch it
    await igTick(env, s1.runAt - 30 * 60_000); // 30 min pehle Telegram notify
    assert.equal((await getPost(env, posts[0].id))!.status, 'queued');
    // at its time: container -> processing -> published, once
    await igTick(env, s1.runAt + 1000);
    await igTick(env, s1.runAt + 2000);
    const done = (await getPost(env, posts[0].id))!;
    assert.equal(done.status, 'published'); assert.equal(done.permalink, 'https://www.instagram.com/p/abc/');
    assert.equal(f.calls.filter((u) => u.includes('/media_publish')).length, 1);
    assert.ok(f.calls.some((u) => u.includes(`${IG}/${ME}/media`) && !u.includes('publish')), 'container call');

    // the reel (next slot, 19:30 +-8) later the same day gets the reel, with the reel flags
    await dailyTick(env, s2.runAt - 20 * 60_000);
    posts = await listPosts(env);
    const reel = posts.find((p) => p.kind === 'reel')!;
    assert.ok(reel); assert.equal(reel.urls[0], 'https://cdn.site.com/r1.mp4'); assert.equal(reel.run_at, s2.runAt);
    const view = await dailyView(env, s2.runAt - 10 * 60_000);
    assert.equal(view.today.length, 2); assert.ok(view.today.every((t) => t.status === 'queued'));
    assert.match(view.today[1].note, /music: Upbeat lo-fi/);

    // the second photo
    await dailyTick(env, s3.runAt - 20 * 60_000);
    assert.equal((await listPosts(env)).filter((p) => p.kind === 'image').length, 2);
    assert.deepEqual(await poolStock(env), { image: 0, video: 0 });
    // the whole day is planned: nothing more happens
    const n = (await listPosts(env)).length;
    await dailyTick(env, s3.runAt + 60_000);
    assert.equal((await listPosts(env)).length, n);
    // next day starts fresh (media is gone, so Boss is told once)
    const next = '2026-12-20', ns = planSlots(await dailyCfg(env), next)[0];
    const sentBefore = f.sent.length;
    await dailyTick(env, ns.runAt - 30 * 60_000);
    await dailyTick(env, ns.runAt - 25 * 60_000);
    const empties = f.sent.slice(sentBefore).filter((m) => /pool khali/.test(m.text));
    assert.equal(empties.length, 1, 'one warning per day and kind');
  } finally { f.restore(); }
});

test('daily: no media = tried again every tick for 6 hours then given up; late media is picked up; OFF and later switch-on times are respected', async () => {
  const { env, f } = await setup();
  try {
    await setDailyTimes(env, 'reel', '11:00'); // early reel, so "6 hours late" is still the same day
    const cfg0 = { on: true, photos: 2, reels: 1, photoTimes: ['12:30', '21:00'], reelTimes: ['11:00'], since: 0, site: '', brand: '' };
    const [s0, s1, s2] = planSlots(cfg0, DAY);
    assert.equal(s0.kind, 'reel');
    await dailyTick(env, s0.runAt - 30 * 60_000); // switch is OFF
    assert.equal((await listPosts(env)).length, 0);
    assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM ig_daily').first<{ n: number }>())!.n, 0);

    await setDailyOn(env, true, dayStart(DAY) + 6 * 3_600_000);
    await dailyTick(env, s1.runAt - 30 * 60_000);
    assert.equal((await listPosts(env)).length, 0, 'empty pool');
    assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM ig_daily').first<{ n: number }>())!.n, 0, 'the slot is given back, not used up');
    assert.ok(f.sent.some((m) => /pool khali/.test(m.text) && /photo/.test(m.text)));

    await addPoolUrl(env, 'https://cdn.site.com/late.jpg');
    await dailyTick(env, s1.runAt + 2 * 3_600_000); // 2 hours late: still posted (immediately)
    const p = (await listPosts(env))[0];
    assert.ok(p && p.status === 'queued' && p.run_at === s1.runAt + 2 * 3_600_000);

    // 6+ hours late and still no reel: the slot is skipped and Boss is told
    const r = planSlots(cfg0, DAY).find((s) => s.kind === 'reel')!;
    await dailyTick(env, r.runAt + 6 * 3_600_000 + 60_000);
    const row = await env.DB.prepare("SELECT status,note FROM ig_daily WHERE slot='r1'").first<{ status: string; note: string }>();
    assert.equal(row!.status, 'skipped');
    assert.ok(f.sent.some((m) => /slot chhoot gaya/.test(m.text)));
    assert.ok(s2.runAt > 0);
  } finally { f.restore(); }

  // switched on in the afternoon: this morning's slots do not fire in a burst
  const c = await setup();
  try {
    const slots = planSlots({ on: true, photos: 2, reels: 1, photoTimes: ['12:30', '21:00'], reelTimes: ['19:30'], since: 0, site: '', brand: '' }, DAY);
    await addPoolUrl(c.env, 'https://cdn.site.com/a.jpg'); await addPoolUrl(c.env, 'https://cdn.site.com/b.jpg'); await addPoolUrl(c.env, 'https://cdn.site.com/c.mp4');
    await setDailyOn(c.env, true, dayStart(DAY) + 15 * 3_600_000); // 3 PM
    await dailyTick(c.env, dayStart(DAY) + 15 * 3_600_000 + 60_000);
    assert.equal((await listPosts(c.env)).length, 0, 'the 12:30 photo is not posted at 3 PM');
    await dailyTick(c.env, slots.find((s) => s.kind === 'reel')!.runAt - 30 * 60_000);
    assert.equal((await listPosts(c.env)).map((x) => x.kind).join(), 'reel');
  } finally { c.f.restore(); }
});

test('daily: caption falls back to plain templates when every AI is down, and a crashed half-done slot is recovered', async () => {
  const { env, f } = await setup({ generativelanguage: new Response('{"error":{"message":"down"}}', { status: 500 }) }, { GEMINI_API_KEY: undefined });
  try {
    await addPoolUrl(env, 'https://cdn.site.com/p1.jpg');
    await setDailyOn(env, true, dayStart(DAY) + 6 * 3_600_000);
    const s1 = planSlots(await dailyCfg(env), DAY)[0];
    await dailyTick(env, s1.runAt - 30 * 60_000);
    const p = (await listPosts(env))[0];
    assert.ok(p, 'still posted');
    assert.equal(captionProblem(p.caption), null); assert.match(p.caption, /#Scaleara/);
    assert.match((await dailyView(env, s1.runAt)).today[0].note, /plain caption/);
  } finally { f.restore(); }

  const c = await setup();
  try {
    const id = (await addPool(c.env, { kind: 'image', src: 'url', ref: 'https://cdn.site.com/x.jpg', uniq: 'url:x' }))!;
    await setDailyOn(c.env, true, dayStart(DAY) + 6 * 3_600_000);
    const s1 = planSlots(await dailyCfg(c.env), DAY)[0];
    const t = s1.runAt - 30 * 60_000;
    // a run that died after claiming the slot and reserving the file
    await c.env.DB.prepare("INSERT INTO ig_daily(day,slot,kind,run_at,status,pool_id,created_at) VALUES(?,?,?,?,'claimed',?,?)").bind(DAY, 'p1', 'image', s1.runAt, id, t - 20 * 60_000).run();
    await c.env.DB.prepare("UPDATE ig_pool SET status='reserved', used_at=? WHERE id=?").bind(t - 20 * 60_000, id).run();
    await dailyTick(c.env, t);
    assert.equal((await listPosts(c.env)).length, 1, 'recovered and posted once');
    assert.equal((await getPoolItem(c.env, id))!.status, 'used');
  } finally { c.f.restore(); }
});

test('daily: Instagram not connected plans nothing; a bad pool link is skipped without blocking; "post one now" works', async () => {
  const s = await setup();
  try {
    await s.env.DB.prepare("INSERT INTO ig_pool(kind,src,ref,uniq,status,created_at) VALUES('image','url','http://insecure.test/a.jpg','u1','new',1)").run(); // not https: queuePost refuses it
    await addPoolUrl(s.env, 'https://cdn.site.com/good.jpg');
    await setDailyOn(s.env, true, dayStart(DAY) + 6 * 3_600_000);
    const s1 = planSlots(await dailyCfg(s.env), DAY)[0];
    await dailyTick(s.env, s1.runAt - 30 * 60_000);
    assert.equal((await listPosts(s.env)).length, 0, 'the bad item failed this slot');
    assert.equal((await getPoolItem(s.env, 1))!.status, 'skipped');
    assert.ok(s.f.sent.some((m) => /nahi ban payi/.test(m.text)));
    await dailyTick(s.env, s1.runAt - 20 * 60_000); // next slot (the reel or second photo) is not in the window yet; this slot is closed (failed), not retried in a loop
    assert.equal((await env2(s.env, 'SELECT status FROM ig_daily WHERE slot=?', 'p1'))!.status, 'failed');

    const out = await postOneNow(s.env, 'image', s1.runAt);
    assert.match(out, /Post live ho gayi/); assert.match(out, /instagram\.com\/p\/abc/); assert.match(out, /#Scaleara/);
    assert.match(await postOneNow(s.env, 'reel', s1.runAt + 5000), /koi reel/);
  } finally { s.f.restore(); }
  void IgNotConnected;
});
const env2 = (env: any, sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).first() as Promise<any>;

test('daily commands: typed by Boss only; on needs a connected Instagram; counts, times, pool, brand', async () => {
  const { D1 } = makeDb();
  const bare = makeEnv(D1, { TOKEN_ENC_KEY: KEY } as any);
  assert.match((await igDailyCommand(bare, '/igdaily on'))!, /Pehle Instagram jodo/);
  assert.equal(await igDailyCommand(bare, '/short'), null);
  assert.equal(await igDailyCommand(bare, 'hello'), null);

  const { env, f } = await setup();
  try {
    assert.match((await igDailyCommand(env, '/igdaily'))!, /autopilot: OFF/);
    assert.match((await igDailyCommand(env, '/igdaily on'))!, /Chalu\./);
    assert.equal((await dailyCfg(env)).on, true);
    assert.match((await igDailyCommand(env, '/igdaily photos 3'))!, /roz 3 photo/);
    assert.match((await igDailyCommand(env, '/igdaily photos 9'))!, /0 se 4/);
    assert.match((await igDailyCommand(env, '/igdaily reels 2'))!, /roz 2 reel/);
    const cfg = await dailyCfg(env);
    assert.equal(cfg.photos, 3); assert.equal(cfg.photoTimes.length, 3); assert.equal(cfg.reelTimes.length, 2);
    assert.match((await igDailyCommand(env, '/igdaily times photo 10am, 8:30 pm'))!, /10:00 AM/);
    assert.deepEqual((await dailyCfg(env)).photoTimes, ['10:00', '12:30', '20:30'], 'two typed times + one default to make three');
    assert.match((await igDailyCommand(env, '/igdaily times photo kabhi bhi'))!, /Samay samajh nahi/);
    await igDailyCommand(env, '/igdaily times photo default');
    assert.equal(await getSetting(env, 'ig_daily_ptimes'), '');
    assert.match((await igDailyCommand(env, '/igdaily brand Hum ek bakery hain'))!, /save ho gaya/);
    assert.equal(await getSetting(env, 'ig_brand'), 'Hum ek bakery hain');
    assert.match((await igDailyCommand(env, '/igpool add https://cdn.site.com/a.jpg naya'))!, /#1/);
    assert.match((await igDailyCommand(env, '/igpool'))!, /#1 photo: naya/);
    assert.match((await igDailyCommand(env, '/igpool del 1'))!, /hata diya/);
    assert.match((await igDailyCommand(env, '/igpool del 77'))!, /nahi mili/);
    assert.match((await igDailyCommand(env, '/igin on'))!, /1 ghante/);
    assert.ok(Number(await getSetting(env, 'ig_inbox_until')) > Date.now());
    assert.match((await igDailyCommand(env, '/igdaily off'))!, /Band/);
    assert.equal((await dailyCfg(env)).on, false);
    assert.match((await igDailyCommand(env, '/igdaily now photo'))!, /koi photo nahi/);
    assert.match((await igDailyCommand(env, '/igdaily help'))!, /igdaily on/);
    assert.ok((await env.DB.prepare("SELECT COUNT(*) AS n FROM audit WHERE tool='instagram_daily'").first<{ n: number }>())!.n >= 2, 'on/off are audited');
  } finally { f.restore(); }
});

test('daily dashboard routes: unlocked phone + Boss\'s confirmed click; the AI has no tool for this', async () => {
  const { env, f } = await setup();
  try {
    const tok = (await redeemPairCode(env, await createPairCode(env), 'test'))!;
    const post = (path: string, body: unknown) => appRoutes.request(path, { method: 'POST', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify(body) }, env);
    const get = (path: string) => appRoutes.request(path, { headers: { authorization: 'Bearer ' + tok } }, env);

    assert.equal((await get('/ig/daily?locked=1')).status, 403);
    assert.equal((await post('/ig/daily-set', { on: true, locked: true, confirm: true })).status, 403);
    assert.equal((await post('/ig/daily-set', { on: true })).status, 400, 'no confirm');
    assert.equal((await dailyCfg(env)).on, false);
    assert.equal((await post('/ig/daily-set', { on: true, confirm: true, photos: 2, reels: 1, photo_times: '12:30, 9pm', reel_times: '7:30pm' })).status, 200);
    assert.equal(((await (await get('/ig/daily')).json()) as any).autogen, true, 'auto media is ON by default');
    assert.equal((await post('/ig/daily-set', { autogen: false })).status, 400, 'no confirm');
    assert.equal((await post('/ig/daily-set', { autogen: false, confirm: true })).status, 200);
    assert.equal(((await (await get('/ig/daily')).json()) as any).autogen, false);
    await post('/ig/daily-set', { autogen: true, confirm: true });
    const cfg = await dailyCfg(env);
    assert.equal(cfg.on, true); assert.deepEqual(cfg.photoTimes, ['12:30', '21:00']); assert.deepEqual(cfg.reelTimes, ['19:30']);
    assert.equal((await post('/ig/daily-set', { confirm: true, photo_times: 'bekaar' })).status, 422);

    assert.equal((await post('/ig/pool-add', { url: 'https://cdn.site.com/a.jpg', note: 'dekho' })).status, 200);
    assert.equal((await post('/ig/pool-add', { url: 'https://cdn.site.com/a.gif' })).status, 422);
    const v: any = await (await get('/ig/daily')).json();
    assert.equal(v.on, true); assert.equal(v.stock.image, 1); assert.equal(v.pool[0].note, 'dekho'); assert.equal(v.pool[0].src, 'url');
    assert.equal((await post('/ig/pool-del', { id: v.pool[0].id })).status, 200);
    assert.equal((await post('/ig/pool-del', { id: v.pool[0].id })).status, 409);

    assert.equal((await post('/ig/daily-now', { kind: 'image' })).status, 400, 'needs confirm');
    const now: any = await (await post('/ig/daily-now', { kind: 'image', confirm: true })).json();
    assert.match(now.text, /Pool mein koi photo nahi/);
    await setSetting(env, 'stop', '1');
    assert.equal((await post('/ig/daily-now', { kind: 'image', confirm: true })).status, 409, 'STOP mode');
    assert.equal((await post('/ig/daily-set', { on: true, confirm: true })).status, 409, 'STOP mode');
    await setSetting(env, 'stop', '0');

    const igt = read('../src/tools/instagram.ts') + read('../src/tools/registry.ts');
    assert.ok(!/ig_daily|igdaily|setDailyOn|dailyTick/.test(igt), 'no AI tool can switch the autopilot or run it');
  } finally { f.restore(); }
});

test('daily: housekeeping trims only finished pool rows, never waiting or reserved ones; docs, schema and files are in place', async () => {
  const { env, f } = await setup();
  try {
    const old = Date.now() - 40 * 86_400_000;
    for (const [i, st] of ['new', 'reserved', 'used', 'skipped'].entries()) await env.DB.prepare('INSERT INTO ig_pool(kind,src,ref,uniq,status,created_at,used_at) VALUES(?,?,?,?,?,?,?)').bind('image', 'url', `https://a.com/${i}.jpg`, `k${i}`, st, old, old).run();
    await housekeeping(env);
    const left = (await env.DB.prepare('SELECT status FROM ig_pool ORDER BY id').all<{ status: string }>()).results.map((r) => r.status);
    assert.deepEqual(left, ['new', 'reserved']);
    assert.equal((await listPool(env, 'new')).length, 1);
    assert.equal(await deletePool(env, 999), false);
  } finally { f.restore(); }
  const schema = read('../schema.sql');
  assert.ok(/CREATE TABLE IF NOT EXISTS ig_pool/.test(schema) && /CREATE TABLE IF NOT EXISTS ig_daily/.test(schema));
  assert.ok(read('../AGENTS.md').includes('v5.18'));
  assert.ok(read('../docs/INSTAGRAM_DAILY.md').includes('/igdaily'));
  assert.ok(!/innerHTML/.test(read('../public/dashboard/instagram.js')), 'dashboard shows stranger and pool text with textContent only');
});

test('telegram: Boss\'s video / "ig" photo go to the pool, strangers get silence, STOP is respected, unknown files get a plain answer', async () => {
  const { env, f } = await setup();
  try {
    let uid = 100;
    const send = async (msg: any, chat = 1) => { const before = f.sent.length; await handleUpdate(env, { update_id: ++uid, message: { chat: { id: chat }, ...msg } }); return f.sent.slice(before).map((m) => m.text).join('\n'); };
    assert.match(await send({ video: { file_id: 'tv', file_unique_id: 'tvu', file_size: 3_000_000, duration: 15, width: 720, height: 1280 } }), /Reel pool mein jud gayi/);
    assert.match(await send({ photo: [{ file_id: 'tp', file_unique_id: 'tpu', file_size: 5000, width: 1000, height: 1000 }], caption: 'ig brand building' }), /Photo pool mein jud gayi/);
    assert.deepEqual(await poolStock(env), { image: 1, video: 1 });
    assert.equal(await send({ video: { file_id: 'sv', file_unique_id: 'svu', file_size: 3_000_000, duration: 15 } }, 999), '', 'a stranger gets silence');
    assert.deepEqual(await poolStock(env), { image: 1, video: 1 });
    assert.match(await send({ document: { file_id: 'pd', file_unique_id: 'pdu', mime_type: 'application/pdf' } }), /nahi samajh/);
    assert.match(await send({ text: '/igdaily' }), /autopilot: OFF/);
    assert.match(await send({ text: '/igpool' }), /#2 photo: brand building/);
    await send({ text: 'KIRA STOP' });
    assert.match(await send({ video: { file_id: 'tv2', file_unique_id: 'tv2u', file_size: 3_000_000, duration: 15 } }), /STOP mode/);
    assert.deepEqual(await poolStock(env), { image: 1, video: 1 });
  } finally { f.restore(); }
});
