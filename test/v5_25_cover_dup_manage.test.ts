// v5.25: reel cover (thumb_offset for older reels), no duplicate reels, lucky draw settings/entries from the dashboard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import '../src/tools/registry.ts';
import { addPool, COVER_MIME, listPool, pinPool, reelThumbOffset, reserveNext, markUsed } from '../src/instagram/pool.ts';
import { autogenAdd } from '../src/instagram/autogen.ts';
import { sameIdea } from '../src/instagram/unique.ts';
import { luckyEntry, luckyManage, luckySaveSettings } from '../src/instagram/luckydraw.ts';
import { getSetting } from '../src/db.ts';

const A = 'Google Business profile sahi karne ke teen asaan tarike dukaan walon';
const B = 'Dukaan walon ke liye Google Business profile sahi karne ke teen asaan tarike';
const C = 'Meesho listing mein photo aur title se order kaise badhaye';
const env = () => makeEnv(makeDb().D1);
const vid = (n: number, note: string, extra: Record<string, unknown> = {}) => ({ kind: 'video', file_id: 'BAACAgUAAxkDAAIBvideo0' + n, unique_id: 'AQADvid0' + n, size: 100, note, ...extra });

test('similar notes are one idea, different ones and very short ones are not', () => {
  assert.ok(sameIdea(A, B));
  assert.ok(!sameIdea(A, C));
  assert.ok(!sameIdea('promo video', 'promo video'));
});

test('the pipeline cannot register the same reel twice, Boss\'s own request still can', async () => {
  const e = env();
  assert.ok(await autogenAdd(e, vid(1, A)));
  assert.equal(await autogenAdd(e, vid(2, B)), null);
  assert.ok(await autogenAdd(e, vid(3, C)));
  assert.ok(await autogenAdd(e, vid(4, B, { manual: true })));
});

test('a waiting copy of a posted reel is skipped, unless Boss pinned it', async () => {
  const e = env();
  const first = (await addPool(e, { kind: 'video', src: 'tg', ref: 'r1', uniq: 'u1', note: A }))!;
  const copy = (await addPool(e, { kind: 'video', src: 'tg', ref: 'r2', uniq: 'u2', note: B }))!;
  const other = (await addPool(e, { kind: 'video', src: 'tg', ref: 'r3', uniq: 'u3', note: C }))!;
  await reserveNext(e, 'video'); await markUsed(e, first, 1);
  assert.equal((await reserveNext(e, 'video'))!.id, other);
  assert.equal((await listPool(e, 'skipped'))[0].id, copy);
  const again = (await addPool(e, { kind: 'video', src: 'tg', ref: 'r4', uniq: 'u4', note: B }))!;
  await pinPool(e, again);
  assert.equal((await reserveNext(e, 'video'))!.id, again);
});

test('cover: older pool reels use the 1.5 s frame, new reels and outside links keep the default', async () => {
  const e = env();
  const old = (await addPool(e, { kind: 'video', src: 'tg', ref: 'r1', uniq: 'u1', mime: 'video/mp4' }))!;
  const fresh = (await autogenAdd(e, vid(5, C, { cover: true })))!;
  assert.equal((await listPool(e)).find((x) => x.id === fresh)!.mime, COVER_MIME);
  assert.equal(await reelThumbOffset(e, `https://k.test/igm/${old}.mp4?e=1&s=2`), 1500);
  assert.equal(await reelThumbOffset(e, `https://k.test/igm/${fresh}.mp4?e=1&s=2`), undefined);
  assert.equal(await reelThumbOffset(e, 'https://example.com/a.mp4'), undefined);
});

test('lucky settings and entry block go to the website with the shared key', async () => {
  const e = makeEnv(makeDb().D1, { SCALEARA_KEY: 's'.repeat(24) } as any);
  const f = stubFetch({ '/api/kira/manage': () => ({ ok: true, movable: true }) });
  try {
    await assert.rejects(luckySaveSettings(e, { prize: 'x', dow: 9, time: '20:00' }), /sahi chuno/);
    await assert.rejects(luckySaveSettings(e, { prize: '', dow: 0, time: '20:00' }), /Inaam/);
    assert.match(await luckySaveSettings(e, { prize: 'Free demo', dow: 5, time: '18:30' }), /Save ho gaya/);
    assert.equal(await getSetting(e, 'ld_last_poll'), '0');
    assert.match(await luckyEntry(e, 3, 'block'), /block/);
    await luckyManage(e, 2);
    assert.ok(f.calls.at(-1)!.endsWith('/api/kira/manage?draw=2'));
  } finally { f.restore(); }
});
