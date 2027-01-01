import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextMove } from '../src/growth/digest.ts';

const src = readFileSync(new URL('../public/dashboard/remix.js', import.meta.url), 'utf8');
const { rmxRank, rmxBestTime } = new Function(src + ';return { rmxRank, rmxBestTime };')();
const NOW = Date.parse('2026-06-20T00:00:00Z');
const at = (day: number, utcHour: number, score: number) => ({ title: 't' + score, score, ts: Date.UTC(2026, 5, day, utcHour) });

test('winner machine: hits and flops against the middle post, young posts ignored', () => {
  const r = rmxRank([at(1, 5, 10), at(2, 5, 100), at(3, 5, 100), at(4, 5, 110), at(5, 5, 400), { title: 'new', score: 9999, ts: NOW }], NOW);
  assert.equal(r.mid, 100);
  assert.deepEqual([r.hits.map((x: any) => x.score), r.flops.map((x: any) => x.score)], [[400], [10]]);
  assert.equal(rmxRank([at(1, 5, 10)], NOW), null);
});

test('winner machine: best time is an IST window with at least 2 posts', () => {
  // 13:00 UTC = 18:30 IST, 03:00 UTC = 08:30 IST
  assert.equal(rmxBestTime([at(1, 13, 300), at(2, 13, 500), at(3, 3, 50), at(4, 3, 70)], NOW).h, 18);
  assert.equal(rmxBestTime([at(1, 13, 300), at(2, 13, 500), at(3, 3, 50)], NOW), null);
});

test('winner machine: the Telegram report names one next move, or nothing', () => {
  const day = 86_400_000;
  const reel = (reach: number, i: number) => ({ id: String(i), ts: NOW - (5 + i) * day, caption: 'reel ' + reach, link: '', likes: 0, comments: 0, reach, shares: 0, saved: 0 });
  assert.match(nextMove([10, 100, 110, 400].map(reel), NOW)!, /reel 400.*Part 2/);
  assert.match(nextMove([10, 100, 100, 110].map(reel), NOW)!, /reel 10.*dobara/);
  assert.equal(nextMove([100, 100, 100, 100].map(reel), NOW), null);
  assert.equal(nextMove([10, 400].map(reel), NOW), null);
});
