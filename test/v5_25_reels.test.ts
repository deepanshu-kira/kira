import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyCfg, planSlots, setDailyCounts } from '../src/instagram/daily.ts';
import { cleanBrief, MAX_BRIEF } from '../src/instagram/manual.ts';
import { pageSummary } from '../src/instagram/research.ts';
import { setSetting } from '../src/db.ts';
import { makeDb, makeEnv } from './helpers.ts';

test('default plan is 1 photo + 4 reels; counts saved for the old plan give way once; up to 5 reels', async () => {
  const env = makeEnv(makeDb().D1);
  await setSetting(env, 'ig_daily_photos', '2'); await setSetting(env, 'ig_daily_reels', '1');
  let c = await dailyCfg(env);
  assert.deepEqual([c.photos, c.reels], [1, 4]);
  await setDailyCounts(env, undefined, 9);
  c = await dailyCfg(env);
  assert.deepEqual([c.photos, c.reels], [1, 5]);
  assert.equal(planSlots(c, '2026-12-22').filter((s) => s.kind === 'reel').length, 5);
});

test('a description keeps its length and lines (not cut to 200)', () => {
  const d = 'Pehli line\n' + 'kahani '.repeat(120);
  const out = cleanBrief(d);
  assert.ok(out.length > 700 && out.includes('\n') && out.length <= MAX_BRIEF);
});

test('page research summarises the best posts', () => {
  const m = (caption: string, likes: number) => ({ id: '1', caption, type: 'VIDEO', product: 'REELS', url: '', thumb: '', link: '', ts: 0, likes, comments: 0 });
  assert.match(pageSummary([m('Kam wali', 1), m('Sabse achhi', 50)]), /Did best:\n- Sabse achhi/);
  assert.equal(pageSummary([]), '');
});
