import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeIg, analyzeYt } from '../src/growth/rules.ts';

const now = Date.parse('2026-12-25T12:00:00+05:30'), DAY = 86_400_000;
const vid = (i: number, o = {}) => ({ id: `v${i}`, publishedAt: new Date(now - (i + 4) * DAY).toISOString(), privacy: 'public', durationSec: 40, views: 100, likes: 5, comments: 0, ...o });
const cur = { seconds: 35, slots: ['13:00', '19:00'] };

test('low watch % shortens the script, never below 25 s', () => {
  const vids = [0, 1, 2, 3, 4].map((i) => vid(i, { avgPct: 40 }));
  assert.deepEqual(analyzeYt(vids, cur, now).find((f) => f.id === 'yt_retention')?.fix, { key: 'tune_short_seconds', to: '30' });
  assert.equal(analyzeYt(vids, { ...cur, seconds: 25 }, now).find((f) => f.id === 'yt_retention')?.fix, undefined);
});
test('with little data nothing is changed', () => {
  assert.ok(analyzeYt([vid(0, { avgPct: 10 })], cur, now).every((f) => !f.fix));
  assert.ok(analyzeIg([], { on: true, reels: 4, reelTimes: ['19:30'], followers: 100 }, now).every((f) => !f.fix));
});
test('weak Instagram reach lowers the reel count', () => {
  const posts = [0, 1, 2, 3, 4].map((i) => ({ ts: now - (i + 3) * DAY, product: 'REELS', caption: 'x', likes: 1, comments: 0, reach: 10, shares: 0, saved: 0 }));
  assert.deepEqual(analyzeIg(posts, { on: true, reels: 4, reelTimes: ['19:30'], followers: 500 }, now).find((f) => f.id === 'ig_reach')?.fix, { key: 'ig_daily_reels', to: '2' });
});
