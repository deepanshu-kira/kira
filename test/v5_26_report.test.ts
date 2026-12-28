import test from 'node:test';
import assert from 'node:assert/strict';
import { digest, igStats, runSlot, ytStats } from '../src/growth/digest.ts';

test('report runs in two slots a day', () => {
  assert.equal(runSlot('2026-12-28', 8), null);
  assert.equal(runSlot('2026-12-28', 9), '2026-12-28 am');
  assert.equal(runSlot('2026-12-28', 20), '2026-12-28 am');
  assert.equal(runSlot('2026-12-28', 21), '2026-12-28 pm');
});

test('digest shows numbers and the change since the last run', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const yt = ytStats([{ id: 'a', title: 'Best one', publishedAt: '2026-12-27T00:00:00Z', privacy: 'public', durationSec: 30, views: 120, likes: 1, comments: 0 }], now);
  const ig = igStats([{ id: '1', ts: now - 1000, product: 'REELS', caption: 'Hi\nmore', likes: 2, comments: 0, reach: 50 }], 40, ['18:00'], now);
  const text = digest({ yt: { findings: [], stats: yt }, ig: { findings: [], stats: ig } }, { at: 0, ytViews: 100, ytMedian: 120, igReach: 60, followers: 38 }, []);
  assert.match(text, /Views: 120 \(\+20\)/);
  assert.match(text, /Followers: 40 \(\+2\)/);
  assert.match(text, /Median reach: 50 \(-10\)/);
  assert.equal(ig.reels[0].caption, 'Hi');
});
