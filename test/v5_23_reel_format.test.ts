// v5.23: Boss can pick the reel style (tips / kahani) in the dashboard; the pipeline gets it in the brief. "auto" adds nothing to the brief.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import '../src/tools/registry.ts';
import { manualPlan, triggerManual, cleanFormat } from '../src/instagram/manual.ts';
import { setSetting } from '../src/db.ts';

const KEY = 'k'.repeat(20);

async function env() {
  const { D1 } = makeDb();
  const e = makeEnv(D1, { INGEST_KEY: KEY, GITHUB_TOKEN: 'ghp_x', GITHUB_REPO: 'me/kira' } as any);
  await setSetting(e, 'quiet_start', 'off');
  return e;
}

test('cleanFormat only lets tips, story or auto through', () => {
  assert.equal(cleanFormat('story'), 'story');
  assert.equal(cleanFormat('tips'), 'tips');
  assert.equal(cleanFormat('<b>x</b>'), 'auto');
  assert.equal(cleanFormat(undefined), 'auto');
});

for (const [pick, expected] of [['story', 'story'], ['tips', 'tips'], ['auto', undefined], ['junk', undefined]] as const) {
  test(`reel style "${pick}" reaches the plan as ${expected ?? 'no format'}`, async () => {
    const e = await env();
    const t = stubFetch({ 'workflows/brandmedia.yml/dispatches': () => new Response(null, { status: 204 }) });
    const r = await triggerManual(e, 'reel', '', Date.now(), pick);
    t.restore();
    assert.equal(r.ok, true);
    const plan = await manualPlan(e, 'reel');
    assert.equal(plan.briefs[0].format, expected);
  });
}

test('a photo never carries a reel style', async () => {
  const e = await env();
  const t = stubFetch({ 'workflows/brandmedia.yml/dispatches': () => new Response(null, { status: 204 }) });
  await triggerManual(e, 'photo', '', Date.now(), 'story');
  t.restore();
  assert.equal((await manualPlan(e, 'photo')).briefs[0].format, undefined);
});
