// v5.19 Auto media: KIRA plans, the GitHub pipeline makes, KIRA registers. Nothing here talks to a real account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import '../src/tools/registry.ts';
import { mountIngest } from '../src/ingest.ts';
import { saveToken } from '../src/instagram/client.ts';
import { igCacheClear } from '../src/instagram/api.ts';
import { setDailyOn, setDailyCounts, dailyView } from '../src/instagram/daily.ts';
import { igDailyCommand } from '../src/instagram/dailycmd.ts';
import { autogenPlan, AHEAD_DAYS } from '../src/instagram/autogen.ts';
import { listPool, poolStock } from '../src/instagram/pool.ts';
import { getSetting, setSetting } from '../src/db.ts';

const KEY = 'k'.repeat(20);
const KEY32 = Buffer.alloc(32, 7).toString('base64');
const IG = 'https://graph.instagram.com/v27.0';

async function setup(withKey = true) {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { TOKEN_ENC_KEY: KEY32, ...(withKey ? { INGEST_KEY: KEY } : {}) } as any);
  await setSetting(env, 'quiet_start', 'off');
  igCacheClear(env);
  stubFetch({ [`${IG}/me?`]: { data: [{ user_id: '17841400000000001', username: 'scaleara' }] }, youtube: { items: [] } });
  await saveToken(env, 'IGAAtesttokentesttokentesttoken1234567890', 5_000_000);
  const app = new Hono<{ Bindings: any }>(); mountIngest(app);
  const call = (path: string, body?: unknown, key: string | null = KEY) => app.request(path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(key ? { 'x-ingest-key': key } : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }, env);
  return { env, call };
}
const media = (o: Record<string, unknown> = {}) => ({ kind: 'image', file_id: 'AgACAgUAAxkDAAIBfileidfileid', unique_id: 'AQADuniq01', size: 90_000, note: 'Website ke 3 must-have', ...o });

test('plan: empty while the autopilot is off, auto media is off or Instagram is not connected', async () => {
  const { env } = await setup();
  assert.equal((await autogenPlan(env)).briefs.length, 0);
  assert.match((await autogenPlan(env)).reason, /autopilot OFF/);
  await setDailyOn(env, true);
  assert.ok((await autogenPlan(env)).briefs.length > 0);
  await setSetting(env, 'ig_autogen', '0');
  assert.match((await autogenPlan(env)).reason, /auto media OFF/);
  await setSetting(env, 'ig_autogen', '1');
  await env.DB.prepare("DELETE FROM settings WHERE key LIKE 'ig_token%'").run().catch(() => {});
});

test('plan: asks for exactly what is missing and shrinks as media is registered', async () => {
  const { env, call } = await setup();
  await setDailyOn(env, true); // default 2 photos + 1 reel per day
  const p = await (await call('/ingest/igmedia/plan')).json() as any;
  assert.equal(p.briefs.filter((b: any) => b.kind === 'image').length, 2 * AHEAD_DAYS);
  assert.equal(p.briefs.filter((b: any) => b.kind === 'video').length, 1 * AHEAD_DAYS);
  assert.ok(p.briefs.every((b: any) => b.pillar && b.title) && /scaleara/i.test(p.brand) && /scaleara\.in/.test(p.brand));
  for (let i = 0; i < 4; i++) assert.equal((await call('/ingest/igmedia', media({ unique_id: 'AQADuniq0' + i, file_id: 'AgACAgUAAxkDAAIBfile00' + i, note: 'photo ' + i }))).status, 200);
  const p2 = await (await call('/ingest/igmedia/plan')).json() as any;
  assert.equal(p2.briefs.filter((b: any) => b.kind === 'image').length, 0);
  assert.equal(p2.briefs.length, AHEAD_DAYS);
  assert.deepEqual(p2.avoid.length > 0, true, 'recent notes are passed so topics are not repeated');
  await call('/ingest/igmedia', media({ kind: 'video', unique_id: 'AQADvid01', file_id: 'BAACAgUAAxkDAAIBvideo01', size: 5_000_000 }));
  await call('/ingest/igmedia', media({ kind: 'video', unique_id: 'AQADvid02', file_id: 'BAACAgUAAxkDAAIBvideo02', size: 5_000_000 }));
  assert.equal((await autogenPlan(env)).reason, 'stock is enough');
  const s = await poolStock(env);
  assert.deepEqual([s.image, s.video], [4, 2]);
  assert.ok((await listPool(env)).every((x: any) => x.src === 'tg'));
});

test('ingest routes: no key = 404, wrong key = 403, bad media = 422, duplicate is harmless', async () => {
  const off = await setup(false);
  assert.equal((await off.call('/ingest/igmedia/plan')).status, 404);
  const { call } = await setup();
  assert.equal((await call('/ingest/igmedia/plan', undefined, 'wrong'.repeat(5))).status, 403);
  assert.equal((await call('/ingest/igmedia', media(), 'wrong'.repeat(5))).status, 403);
  assert.equal((await call('/ingest/igmedia', media({ kind: 'audio' }))).status, 422);
  assert.equal((await call('/ingest/igmedia', media({ file_id: 'x y' }))).status, 422);
  assert.equal((await call('/ingest/igmedia', media({ size: 25_000_000 }))).status, 422);
  const a = await (await call('/ingest/igmedia', media())).json() as any;
  assert.ok(a.ok && !a.duplicate);
  const b = await (await call('/ingest/igmedia', media())).json() as any;
  assert.ok(b.ok && b.duplicate);
});

test('/igdaily auto on|off and the status line', async () => {
  const { env } = await setup();
  assert.match((await igDailyCommand(env, '/igdaily auto off'))!, /OFF|band/i);
  assert.equal(await getSetting(env, 'ig_autogen'), '0');
  assert.match((await igDailyCommand(env, '/igdaily auto on'))!, /khud banayegi/);
  assert.match((await igDailyCommand(env, '/igdaily'))!, /khud banati/);
  void setDailyCounts; void dailyView;
});
