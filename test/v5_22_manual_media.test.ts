// v5.22 "Photo banao" / "Reel banao": Boss's own click starts ONE item on the GitHub pipeline; the file lands at the front of the pool; posting is a separate click.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Hono } from 'hono';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import '../src/tools/registry.ts';
import { mountIngest } from '../src/ingest.ts';
import { saveToken } from '../src/instagram/client.ts';
import { igCacheClear } from '../src/instagram/api.ts';
import { manualState, manualPlan, triggerManual, clearManual, previewPath, COOLDOWN_MS, LATE_AFTER_MS } from '../src/instagram/manual.ts';
import { listPool, addPool } from '../src/instagram/pool.ts';
import { getSetting, setSetting } from '../src/db.ts';

const KEY = 'k'.repeat(20);
const KEY32 = Buffer.alloc(32, 7).toString('base64');
const IG = 'https://graph.instagram.com/v27.0';
const media = (o: Record<string, unknown> = {}) => ({ kind: 'image', file_id: 'AgACAgUAAxkDAAIBfileidfileid', unique_id: 'AQADuniq01', size: 90_000, note: 'Website ke 3 must-have', ...o });

async function setup(extra: Record<string, unknown> = { GITHUB_TOKEN: 'ghp_x', GITHUB_REPO: 'me/kira' }) {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { TOKEN_ENC_KEY: KEY32, INGEST_KEY: KEY, PUBLIC_URL: 'https://kira.example.workers.dev', ...extra } as any);
  await setSetting(env, 'quiet_start', 'off');
  igCacheClear(env);
  stubFetch({ [`${IG}/me?`]: { data: [{ user_id: '17841400000000001', username: 'scaleara' }] }, youtube: { items: [] } });
  await saveToken(env, 'IGAAtesttokentesttokentesttoken1234567890', 5_000_000);
  const app = new Hono<{ Bindings: any }>(); mountIngest(app);
  const call = (path: string, body?: unknown) => app.request(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'x-ingest-key': KEY, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }, env);
  return { env, call };
}
const dispatchOk = (seen: { url?: string; body?: any }[]) => stubFetch({ 'workflows/brandmedia.yml/dispatches': (u: string) => { seen.push({ url: u }); return new Response(null, { status: 204 }); } });

test('click starts the workflow with manual=photo, even while the daily autopilot is OFF', async () => {
  const { env } = await setup();
  const seen: any[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => { seen.push({ url: String(i), body: JSON.parse(init.body) }); return new Response(null, { status: 204 }); }) as typeof fetch;
  try {
    const r = await triggerManual(env, 'photo', 'Website <b>1999</b> se https://x.com');
    assert.equal(r.ok, true);
    assert.equal(seen[0].url, 'https://api.github.com/repos/me/kira/actions/workflows/brandmedia.yml/dispatches');
    assert.deepEqual(seen[0].body.inputs, { manual: 'photo', dry: 'false' });
    const st = await manualState(env, 'photo');
    assert.equal(st.state, 'making');
    assert.doesNotMatch(st.topic, /<|https?:/); // cleaned like every pool note
  } finally { globalThis.fetch = real; }
});

test('no GitHub secrets, no INGEST_KEY, STOP mode: a plain sentence and no request is stored', async () => {
  const a = await setup({});
  const r = await triggerManual(a.env, 'reel', '');
  assert.equal(r.ok, false); assert.match(r.message, /GITHUB_TOKEN/);
  assert.equal((await manualState(a.env, 'reel')).state, 'idle');
  const b = await setup({ GITHUB_TOKEN: 't', GITHUB_REPO: 'me/kira', INGEST_KEY: '' });
  assert.match((await triggerManual(b.env, 'reel', '')).message, /INGEST_KEY/);
});

test('a failed dispatch (401/404/422/network) leaves nothing "making"', async () => {
  for (const status of [401, 404, 422, 500]) {
    const { env } = await setup();
    const t = stubFetch({ 'workflows/brandmedia.yml/dispatches': () => new Response('x', { status }) });
    const r = await triggerManual(env, 'photo', '');
    t.restore();
    assert.equal(r.ok, false, String(status));
    assert.equal((await manualState(env, 'photo')).state, 'idle', String(status));
  }
});

test('a second tap while it is being made is refused (one run per kind), photo and reel are independent', async () => {
  const { env } = await setup();
  const t = dispatchOk([]);
  assert.equal((await triggerManual(env, 'photo', '')).ok, true);
  const again = await triggerManual(env, 'photo', '');
  assert.equal(again.ok, false); assert.match(again.message, /ban rahi hai/);
  assert.equal((await triggerManual(env, 'reel', '')).ok, true);
  t.restore();
});

test('plan route: one brief of the asked kind, topic from KIRA\'s own record, empty when nothing was requested', async () => {
  const { env, call } = await setup();
  const none = await (await call('/ingest/igmedia/plan?manual=photo')).json() as any;
  assert.equal(none.briefs.length, 0);
  const t = dispatchOk([]);
  await triggerManual(env, 'reel', 'NFC tag demo');
  t.restore();
  const j = await (await call('/ingest/igmedia/plan?manual=reel&topic=EVIL')).json() as any;
  assert.equal(j.briefs.length, 1);
  assert.equal(j.briefs[0].kind, 'video');
  assert.match(j.briefs[0].angle, /NFC tag demo/);
  assert.doesNotMatch(JSON.stringify(j), /EVIL/); // a topic in the URL is ignored
  const photo = await (await call('/ingest/igmedia/plan?manual=photo')).json() as any;
  assert.equal(photo.briefs.length, 0); // only the reel was requested
});

test('plan route still needs INGEST_KEY, and an expired request gets no plan', async () => {
  const { env } = await setup();
  const t = dispatchOk([]);
  await triggerManual(env, 'photo', '', Date.now() - 2 * 3_600_000);
  t.restore();
  assert.equal((await manualPlan(env, 'photo')).briefs.length, 0);
  const app = new Hono<{ Bindings: any }>(); mountIngest(app);
  assert.equal((await app.request('/ingest/igmedia/plan?manual=photo', { headers: { 'x-ingest-key': 'wrong'.repeat(5) } }, env)).status, 403);
});

test('register with manual:true pins the item at the front and the state becomes ready; the same file twice does nothing', async () => {
  const { env, call } = await setup();
  await addPool(env, { kind: 'image', src: 'tg', ref: 'AgACAgUAAxkDAAIBolder0001', uniq: 'tg:old', note: 'purani' });
  const t = dispatchOk([]);
  await triggerManual(env, 'photo', '');
  t.restore();
  const r1 = await (await call('/ingest/igmedia', media({ manual: true }))).json() as any;
  assert.equal(r1.ok, true);
  const st = await manualState(env, 'photo');
  assert.equal(st.state, 'ready'); assert.equal(st.item?.id, r1.id);
  const list = await listPool(env, 'new', 10);
  assert.equal(list[0].id, r1.id, 'manual item goes first');
  assert.equal((await (await call('/ingest/igmedia', media({ manual: true }))).json() as any).duplicate, true);
});

test('a manual flag without a fresh request does not pin anything (the normal pool order stays)', async () => {
  const { env, call } = await setup();
  await addPool(env, { kind: 'image', src: 'tg', ref: 'AgACAgUAAxkDAAIBolder0001', uniq: 'tg:old', note: 'purani' });
  const r = await (await call('/ingest/igmedia', media({ manual: true }))).json() as any;
  assert.equal(r.ok, true);
  assert.equal((await listPool(env, 'new', 10))[0].note, 'purani');
  assert.equal((await manualState(env, 'photo')).state, 'idle');
});

test('late after 35 minutes, "rukavat hatao" clears it, and an item that was posted or deleted ends the cycle', async () => {
  const { env, call } = await setup();
  const t = dispatchOk([]);
  const now = Date.now();
  await triggerManual(env, 'reel', '', now - LATE_AFTER_MS - 60_000);
  t.restore();
  assert.equal((await manualState(env, 'reel', now)).state, 'late');
  await clearManual(env, 'reel');
  assert.equal((await manualState(env, 'reel')).state, 'idle');
  const t2 = dispatchOk([]);
  await triggerManual(env, 'photo', '', now - COOLDOWN_MS - 1000);
  t2.restore();
  const id = (await (await call('/ingest/igmedia', media({ manual: true }))).json() as any).id;
  await env.DB.prepare("UPDATE ig_pool SET status='used' WHERE id=?").bind(id).run();
  assert.equal((await manualState(env, 'photo')).state, 'idle');
});

test('preview path is a same-origin signed /igm/ link, only for Telegram items that are still waiting', async () => {
  const { env } = await setup();
  const id = (await addPool(env, { kind: 'image', src: 'tg', ref: 'AgACAgUAAxkDAAIBsome0001', uniq: 'tg:p1' }))!;
  const p = await previewPath(env, id);
  assert.match(p!.path, /^\/igm\/\d+\.jpg\?e=\d+&s=[0-9a-f]{64}$/);
  const u = (await addPool(env, { kind: 'image', src: 'url', ref: 'https://example.com/a.jpg', uniq: 'url:a' }))!;
  assert.equal(await previewPath(env, u), null);
  assert.equal(await previewPath(env, 99999), null);
});

test('the dashboard has separate Photo and Reel buttons, uses textContent only, and never auto-posts on "banao"', () => {
  const src = readFileSync(new URL('../public/dashboard/instagram.js', import.meta.url), 'utf8');
  assert.match(src, /'Photo banao'/); assert.match(src, /'Reel banao'/);
  assert.doesNotMatch(src, /innerHTML/);
  const maker = src.slice(src.indexOf('async function igMaker'), src.indexOf('function igMakeSwitch'));
  assert.match(maker, /manual-make/);
  assert.equal((maker.match(/daily-now/g) || []).length, 1, 'posting is one separate, confirmed click');
  assert.match(maker, /confirm\(/);
});

test('igMakeView maps the server state to what the box shows', () => {
  const src = readFileSync(new URL('../public/dashboard/instagram.js', import.meta.url), 'utf8');
  const ctx = vm.createContext({ store: { get: (_k: string, d: unknown) => d, set: () => {} }, Date, JSON, Math, Number, String, Set, Map, Array, Object });
  vm.runInContext(src, ctx);
  const v = (o: unknown, now?: number) => vm.runInContext(`igMakeView(${JSON.stringify(o)}, ${now ?? 'Date.now()'})`, ctx) as any;
  assert.equal(v(null).mode, 'idle');
  assert.equal(v({ state: 'idle' }).mode, 'idle');
  assert.equal(v({ state: 'making', at: 1_000_000 }, 1_000_000 + 3 * 60_000).text, '3 minute se ban rahi hai...');
  assert.equal(v({ state: 'ready', at: 1, item: { id: 4, note: 'x' } }).mode, 'ready');
  assert.equal(v({ state: 'ready', at: 1 }).mode, 'idle'); // ready without an item is never shown as ready
  assert.equal(v({ state: 'late', at: 0 }).mode, 'late');
});
