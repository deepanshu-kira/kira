import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { getTool } from '../src/tools/registry.ts';
import { queuePost, getPost } from '../src/instagram/posts.ts';
import { noticeTick } from '../src/instagram/notice.ts';
import { scheduleShort, autoPublishTick, getPending, dropPending } from '../src/shorts/auto.ts';
import { recordShort } from '../src/shorts/store.ts';
import { setSetting } from '../src/db.ts';

const MIN = 60_000, NOW = Date.parse('2026-12-22T11:00:00+05:30');
function setup() {
  const { D1, db } = makeDb();
  return { db, env: makeEnv(D1, { GITHUB_TOKEN: 't', GITHUB_REPO: 'a/b' } as any) };
}

test('short: late tick still notifies first, publishes only 30 minutes later; reject removes it', async () => {
  void getTool;
  const { env } = setup();
  await setSetting(env, 'quiet_start', 'off');
  const f = stubFetch({ 'https://api.telegram.org': { ok: true, result: {} }, 'https://api.github.com': {} });
  const row = (await recordShort(env, { ist_day: '2026-12-22', title: 'x', video_id: 'abcdefgh123', privacy: 'private' }, NOW))!;
  await scheduleShort(env, row, 8, '', NOW);
  const late = NOW + 5 * 60 * MIN; // cron was off past the slot
  await autoPublishTick(env, late);
  const [p] = await getPending(env);
  assert.equal(p.asked, true);
  assert.equal(p.at, late + 30 * MIN);
  assert.equal(p.tries, 0);
  await dropPending(env, row.id);
  assert.equal((await getPending(env)).length, 0);
  (f as any).restore?.();
});

test('instagram: a scheduled post is announced once and always gets 30 minutes', async () => {
  const { env } = setup();
  await setSetting(env, 'quiet_start', 'off');
  stubFetch({ 'https://api.telegram.org': { ok: true, result: {} } });
  const id = await queuePost(env, { kind: 'image', urls: ['https://site.com/a.jpg'], caption: 'c', runAt: NOW + 40 * MIN }, NOW);
  await noticeTick(env, NOW + 30 * MIN);
  const at = (await getPost(env, id))!.run_at;
  assert.equal(at, NOW + 60 * MIN);
  await noticeTick(env, NOW + 35 * MIN);
  assert.equal((await getPost(env, id))!.run_at, at);
});
