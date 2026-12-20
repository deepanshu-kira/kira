// v5.21 Instagram control: pause, weekdays, slot skip, footer, queued post edit / retry, cancel gives the media back, pool pin + note, rule test.
// Meta, Telegram and Gemini are stubbed: nothing here talks to a real account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import '../src/tools/registry.ts';
import { saveToken } from '../src/instagram/client.ts';
import { igCacheClear } from '../src/instagram/api.ts';
import { cancelPost, editQueued, getPost, queuePost, retryable, retryPost } from '../src/instagram/posts.ts';
import { cleanFooter, dailyCfg, dailyHistory, dailyTick, dailyView, parseDays, planSlots, setDailyOn, setDays, setFooter, setPause, skipSlot, skipToday, unskipSlot, weekdayOf, withFooter } from '../src/instagram/daily.ts';
import { addPool, getPoolItem, listPool, markUsed, pinPool, reserveNext, setPoolNote, unpinPool } from '../src/instagram/pool.ts';
import { testComment, type IgRule } from '../src/instagram/auto.ts';
import { igDailyCommand } from '../src/instagram/dailycmd.ts';
import { setSetting } from '../src/db.ts';
import { istParts } from '../src/friday/schedule.ts';

const KEY = Buffer.alloc(32, 7).toString('base64');
const TOKEN = 'IGAAtesttokentesttokentesttoken1234567890';
const IG = 'https://graph.instagram.com/v27.0';
const ME = '17841400000000001';
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

async function setup() {
  const { D1, db } = makeDb();
  const env = makeEnv(D1, { TOKEN_ENC_KEY: KEY, GEMINI_API_KEY: 'k' } as any);
  await setSetting(env, 'quiet_start', 'off');
  igCacheClear(env);
  const f = stubFetch({ [`${IG}/me?`]: { data: [{ user_id: ME, username: 'scaleara' }] }, generativelanguage: { candidates: [{ content: { parts: [{ text: '{}' }] } }] } });
  await saveToken(env, TOKEN, 5_000_000);
  return { env, db, f };
}
const media = (n: number) => ({ kind: 'image' as const, src: 'url' as const, ref: `https://a.test/p${n}.jpg`, uniq: `url:p${n}` });

test('pool: pin puts an item first, unpin undoes it, a note can be set, a cancelled post gives its media back at the front', async () => {
  const { env, f } = await setup();
  try {
    const a = (await addPool(env, media(1)))!, b = (await addPool(env, media(2)))!, c = (await addPool(env, media(3)))!;
    assert.deepEqual((await listPool(env, 'new')).map((i) => i.id), [a, b, c]);
    assert.ok(await pinPool(env, c, 1000));
    assert.deepEqual((await listPool(env, 'new')).map((i) => i.id), [c, a, b], 'pinned first');
    assert.ok(await pinPool(env, b, 2000));
    assert.deepEqual((await listPool(env, 'new')).map((i) => i.id), [b, c, a], 'newest pin goes first');
    assert.ok(await unpinPool(env, b));
    assert.equal((await reserveNext(env, 'image'))!.id, c, 'the autopilot takes the pinned one');
    assert.equal(await pinPool(env, c), false, 'a reserved item cannot be pinned');
    assert.ok(await setPoolNote(env, a, '  Website ka <b>naya</b> design https://x.com  '));
    assert.equal((await getPoolItem(env, a))!.note, 'Website ka naya design');
    assert.equal(await setPoolNote(env, c, 'x'), false, 'only waiting items');

    // a post made from item a is cancelled: the item is waiting again, first in line
    const postId = await queuePost(env, { kind: 'image', urls: ['https://a.test/p1.jpg'], caption: 'Hello there friends #one #two #three', runAt: Date.now() + 3_600_000 });
    await markUsed(env, a, postId);
    assert.equal((await getPoolItem(env, a))!.status, 'used');
    assert.ok(await cancelPost(env, postId));
    const back = (await getPoolItem(env, a))!;
    assert.equal(back.status, 'new'); assert.equal(back.post_id, null); assert.ok(back.used_at > 0);
    assert.equal((await listPool(env, 'new'))[0].id, a, 'cancelled media is first again');
    assert.equal(await cancelPost(env, postId), false, 'cannot cancel twice');
  } finally { f.restore(); }
});

test('queued post: caption and time can be edited, checks still apply, and only a queued post can change', async () => {
  const { env, f } = await setup();
  try {
    const now = 1_800_000_000_000;
    const id = await queuePost(env, { kind: 'image', urls: ['https://a.test/p.jpg'], caption: 'Pehla caption #a #b #c', runAt: now + 3_600_000 }, now);
    assert.ok(await editQueued(env, id, { caption: 'Naya caption #x #y #z', runAt: now + 7_200_000 }, now));
    const p = (await getPost(env, id))!;
    assert.equal(p.caption, 'Naya caption #x #y #z'); assert.equal(p.run_at, now + 7_200_000);
    assert.ok(await editQueued(env, id, { runAt: now - 5000 }, now));
    assert.equal((await getPost(env, id))!.run_at, now, 'a time in the past means now');
    await assert.rejects(() => editQueued(env, id, { caption: 'x'.repeat(2300) }, now), /2200|caption/i);
    await assert.rejects(() => editQueued(env, id, { runAt: now + 90 * 86_400_000 }, now), /60 din/);
    await env.DB.prepare("UPDATE ig_posts SET status='processing' WHERE id=?").bind(id).run();
    assert.equal(await editQueued(env, id, { caption: 'ab' }, now), false, 'started posts are not edited');
  } finally { f.restore(); }
});

test('retry: only a failure that cannot have published is retried', async () => {
  const { env, f } = await setup();
  try {
    assert.equal(retryable({ status: 'failed', error: 'Instagram ne media accept nahi kiya (ERROR). Link check karo.', media_id: null }), true);
    assert.equal(retryable({ status: 'failed', error: 'Publish ke waqt error aaya, Instagram app mein check karo', media_id: null }), false);
    assert.equal(retryable({ status: 'failed', error: 'Pata nahi chala post gayi ya nahi. Instagram app mein check karo.', media_id: null }), false);
    assert.equal(retryable({ status: 'failed', error: 'x', media_id: '17990' }), false);
    assert.equal(retryable({ status: 'queued', error: null, media_id: null }), false);
    const ok = await queuePost(env, { kind: 'image', urls: ['https://a.test/p.jpg'], caption: 'Caption yahan #a #b #c' });
    await env.DB.prepare("UPDATE ig_posts SET status='failed', error='Instagram ne media accept nahi kiya (ERROR)', tries=3, container='C9' WHERE id=?").bind(ok).run();
    assert.ok(await retryPost(env, ok));
    const p = (await getPost(env, ok))!;
    assert.equal(p.status, 'queued'); assert.equal(p.tries, 0); assert.equal(p.container, null);
    const unsure = await queuePost(env, { kind: 'image', urls: ['https://a.test/q.jpg'], caption: 'Dusra caption #a #b #c' });
    await env.DB.prepare("UPDATE ig_posts SET status='failed', error='Pata nahi chala post gayi ya nahi.' WHERE id=?").bind(unsure).run();
    assert.equal(await retryPost(env, unsure), false);
  } finally { f.restore(); }
});

test('daily: weekdays, pause, skip a slot, footer', async () => {
  const { env, f } = await setup();
  try {
    assert.deepEqual(parseDays('mon, wed ,Fri'), [1, 3, 5]);
    assert.deepEqual(parseDays('2,4'), [2, 4]);
    assert.deepEqual(parseDays(''), [0, 1, 2, 3, 4, 5, 6]);
    assert.deepEqual(parseDays('nonsense'), [0, 1, 2, 3, 4, 5, 6], 'nothing understood = every day');
    assert.equal(weekdayOf('2026-12-21'), 1); // a Monday

    assert.equal(cleanFooter('  WhatsApp <b>karo</b>  \n  abhi '), 'WhatsApp karo abhi');
    assert.equal(withFooter('Hook\n\nBody\n\n#a #b #c', 'WhatsApp: bio mein'), 'Hook\n\nBody\n\nWhatsApp: bio mein\n\n#a #b #c', 'before the hashtag block');
    assert.equal(withFooter('Hook\n\nBody', 'Footer'), 'Hook\n\nBody\n\nFooter');
    assert.equal(withFooter('Hook\n\nFooter', 'Footer'), 'Hook\n\nFooter', 'never twice');
    assert.equal(withFooter('Hook', ''), 'Hook');
    assert.equal(await setFooter(env, 'Free demo: WhatsApp karo'), 'Free demo: WhatsApp karo');
    assert.equal((await dailyCfg(env)).footer, 'Free demo: WhatsApp karo');

    await setDays(env, 'mon,wed'); assert.deepEqual((await dailyCfg(env)).days, [1, 3]);
    await setDays(env, 'all'); assert.deepEqual((await dailyCfg(env)).days, [0, 1, 2, 3, 4, 5, 6]);

    const now = Date.now();
    assert.equal(await setPause(env, 5, now), now + 5 * 3_600_000);
    assert.equal((await dailyView(env, now)).paused_until, now + 5 * 3_600_000);
    assert.equal(await setPause(env, 99999, now), now + 14 * 24 * 3_600_000, 'capped at 14 days');
    assert.equal(await setPause(env, 0, now), 0);
    assert.equal((await dailyView(env, now)).paused_until, 0);

    // while paused, or on a day that is not a posting day, the tick prepares nothing even with media waiting
    await setDailyOn(env, true, 0);
    await addPool(env, media(11)); await addPool(env, media(12));
    const cfg = await dailyCfg(env);
    const day = istParts(now).day;
    const first = planSlots(cfg, day).find((s) => s.kind === 'image')!;
    const at = first.runAt - 10 * 60_000;
    await setPause(env, 5, at);
    await dailyTick(env, at);
    assert.equal(Number((await env.DB.prepare('SELECT COUNT(*) AS n FROM ig_daily').first<{ n: number }>())!.n), 0, 'paused: nothing prepared');
    await setPause(env, 0, at);
    await setDays(env, String((weekdayOf(day) + 1) % 7));
    await dailyTick(env, at);
    assert.equal(Number((await env.DB.prepare('SELECT COUNT(*) AS n FROM ig_daily').first<{ n: number }>())!.n), 0, 'not a posting day: nothing prepared');
    assert.equal((await dailyView(env, at)).today_ok, false);
    await setDays(env, 'all');

    // skip one slot: it is recorded as skipped and never prepared; unskip gives it back
    const live = (n: number) => planSlots(cfg, day).filter((s) => s.runAt + 6 * 3_600_000 > n);
    const slot = live(first.runAt - 3_600_000)[0];
    assert.ok(await skipSlot(env, slot.slot, first.runAt - 3_600_000));
    assert.equal(await skipSlot(env, slot.slot, first.runAt - 3_600_000), false, 'already skipped');
    assert.equal(await skipSlot(env, 'zz9'), false, 'unknown slot');
    const row = await env.DB.prepare('SELECT status,note FROM ig_daily WHERE slot=?').bind(slot.slot).first<{ status: string; note: string }>();
    assert.equal(row!.status, 'skipped');
    assert.ok(await unskipSlot(env, slot.slot));
    assert.equal(await unskipSlot(env, slot.slot), false);
    const hist = await dailyHistory(env, 7, now);
    assert.ok(Array.isArray(hist));
    assert.equal(typeof (await skipToday(env, now)), 'number');
  } finally { f.restore(); }
});

test('rule test: shows what a comment would do, sends nothing', () => {
  const rules: IgRule[] = [{ id: 1, words: 'price, rate, kitne ka', reply: 'Hi {name}! DM kar do | Thanks {name}', active: 1, hits: 0 }, { id: 2, words: 'seo', reply: 'x', active: 0, hits: 0 }];
  const t = testComment('Bhai website ka rate kya hai?', rules, true, 'ravi');
  assert.equal(t.rule!.id, 1); assert.equal(t.reply, 'Hi @ravi! DM kar do'); assert.deepEqual(t.all, ['Hi @ravi! DM kar do', 'Thanks @ravi']); assert.equal(t.spam, false);
  assert.equal(testComment('seo chahiye', rules, true).rule, null, 'a switched-off rule does not match');
  const s = testComment('earn money fast, DM me www.x.com', rules, true);
  assert.equal(s.spam, true); assert.equal(s.hides, true);
  assert.equal(testComment('earn money fast, DM me', rules, false).hides, false, 'hide switch off: nothing is hidden');
});

test('telegram commands: pause, resume, days, skip today, footer', async () => {
  const { env, f } = await setup();
  try {
    assert.match((await igDailyCommand(env, '/igdaily pause 24'))!, /24 ghante/);
    assert.ok((await dailyCfg(env)).pauseUntil > Date.now());
    assert.match((await igDailyCommand(env, '/igdaily pause abc'))!, /Aise likho/);
    assert.match((await igDailyCommand(env, '/igdaily resume'))!, /chalu/i);
    assert.equal((await dailyCfg(env)).pauseUntil, 0);
    assert.match((await igDailyCommand(env, '/igdaily days mon,fri'))!, /Som, Shukra/);
    assert.match((await igDailyCommand(env, '/igdaily days all'))!, /roz/);
    assert.match((await igDailyCommand(env, '/igdaily footer WhatsApp karo'))!, /WhatsApp karo/);
    assert.match((await igDailyCommand(env, '/igdaily footer off'))!, /hata/);
    assert.equal((await dailyCfg(env)).footer, '');
    assert.match((await igDailyCommand(env, '/igdaily skip'))!, /skip today/);
  } finally { f.restore(); }
});

test('routes: the new Instagram routes are Boss-only clicks (locked phone, confirm) and none of them is an AI tool', () => {
  const routes = read('../src/app/igroutes.ts');
  for (const r of ['post-edit', 'post-now', 'post-retry', 'daily-slot']) {
    const body = routes.slice(routes.indexOf(`'/ig/${r}'`), routes.indexOf(`'/ig/${r}'`) + 500);
    assert.match(body, /b\.locked/, r); assert.match(body, /b\.confirm !== true/, r);
  }
  for (const r of ['pool-pin', 'pool-note', 'rule-test', 'rule-edit']) assert.match(routes.slice(routes.indexOf(`'/ig/${r}'`), routes.indexOf(`'/ig/${r}'`) + 300), /b\.locked/, r);
  assert.match(routes.slice(routes.indexOf("'/ig/post-now'"), routes.indexOf("'/ig/post-now'") + 600), /isStopped/);
  const tools = read('../src/tools/registry.ts') + read('../src/tools/instagram.ts');
  for (const n of ['setPause', 'skipSlot', 'skipToday', 'setFooter', 'setDays', 'editQueued', 'retryPost', 'pinPool', 'setPoolNote']) assert.ok(!tools.includes(n), `${n} must not be reachable from a tool`);
});

test('audit: cancel + redo sends the media to the BACK of the line, plain cancel to the front', async () => {
  const { env, f } = await setup();
  try {
    const a = (await addPool(env, media(21)))!, b = (await addPool(env, media(22)))!;
    const p1 = await queuePost(env, { kind: 'image', urls: ['https://a.test/p21.jpg'], caption: 'Hello there friends #one #two #three', runAt: Date.now() + 3_600_000 });
    await markUsed(env, a, p1);
    assert.ok(await cancelPost(env, p1, Date.now(), true));
    assert.equal((await reserveNext(env, 'image'))!.id, b, 'redo picks a different item');
  } finally { f.restore(); }
});
