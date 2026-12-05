// v5.8.4 audit fixes: SSRF host checks, lock on private routes, robust outbox/meetings/approvals, WhatsApp number cleaning.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkUrl } from '../src/ai/share.ts';
import { appRoutes } from '../src/app/routes.ts';
import { createPairCode, redeemPairCode } from '../src/app/devices.ts';
import { claimOutbox } from '../src/app/outbox.ts';
import { approvePending } from '../src/tools/exec.ts';
import { makeDb, makeEnv } from './helpers.ts';

const fresh = () => { const { D1, db } = makeDb(); return { env: makeEnv(D1), db }; };
async function paired(env: any) { return (await redeemPairCode(env, await createPairCode(env), 'test'))!; }

test('v5.8.4: checkUrl refuses trailing-dot and private-looking hosts', () => {
  for (const bad of ['https://localhost./x', 'https://LOCALHOST/x', 'https://router.local/', 'https://nas.localdomain/', 'https://wiki.intranet/', 'https://box.internal./', 'https://127.0.0.1/', 'https://[::1]/', 'http://example.com/'])
    assert.throws(() => checkUrl(bad), undefined, bad);
  assert.equal(checkUrl('https://www.example.org/page').hostname, 'www.example.org');
});

test('v5.8.4: private routes wait for unlock (query or header), and work when unlocked', async () => {
  const { env } = fresh();
  const tok = await paired(env);
  const h = { authorization: 'Bearer ' + tok };
  const lockedGets = ['/facts?locked=1', '/audit?locked=1', '/meetings?locked=1', '/approvals?locked=1', '/export?locked=1'];
  for (const p of lockedGets) assert.equal((await appRoutes.request(p, { headers: h }, env)).status, 403, p);
  for (const p of ['/facts', '/audit', '/meetings', '/approvals', '/export']) assert.equal((await appRoutes.request(p, { headers: { ...h, 'x-kira-locked': '1' } }, env)).status, 403, 'header ' + p);
  for (const p of ['/facts', '/audit', '/meetings', '/approvals', '/export']) assert.equal((await appRoutes.request(p, { headers: h }, env)).status, 200, 'open ' + p);
  assert.equal((await appRoutes.request('/restore', { method: 'POST', headers: { ...h, 'x-kira-locked': '1' }, body: '{}' }, env)).status, 403);
  assert.equal((await appRoutes.request('/facts', { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x', locked: true }) }, env)).status, 403);
  assert.equal((await appRoutes.request('/facts/1?locked=1', { method: 'DELETE', headers: h }, env)).status, 403);
  assert.equal((await appRoutes.request('/devices/abcdef?locked=1', { method: 'DELETE', headers: h }, env)).status, 403);
});

test('v5.8.4: one unreadable outbox row does not lose the other commands', async () => {
  const { env, db } = fresh();
  const now = Date.now();
  db.prepare("INSERT INTO outbox(kind,payload,created_at) VALUES('a','{\"x\":1}',?)").run(now);
  db.prepare("INSERT INTO outbox(kind,payload,created_at) VALUES('b','{not json',?)").run(now);
  db.prepare("INSERT INTO outbox(kind,payload,created_at) VALUES('c','{\"y\":2}',?)").run(now);
  const got = await claimOutbox(env);
  assert.deepEqual(got.map((r) => r.kind), ['a', 'c']);
  const bad: any = db.prepare("SELECT status FROM outbox WHERE kind='b'").get();
  assert.equal(bad.status, 'failed');
});

test('v5.8.4: /meetings survives a damaged actions column', async () => {
  const { env, db } = fresh();
  const tok = await paired(env);
  db.prepare("INSERT INTO meetings(ts,title,summary,actions) VALUES(?,?,?,?)").run(Date.now(), 'ok', 's', '["a"]');
  db.prepare("INSERT INTO meetings(ts,title,summary,actions) VALUES(?,?,?,?)").run(Date.now(), 'bad', 's', '[oops');
  const res = await appRoutes.request('/meetings', { headers: { authorization: 'Bearer ' + tok } }, env);
  assert.equal(res.status, 200);
  const j: any = await res.json();
  assert.equal(j.items.length, 2);
  assert.ok(j.items.every((m: any) => Array.isArray(m.actions)));
});

test('v5.8.4: an approval with damaged args fails cleanly instead of sticking in "running"', async () => {
  const { env, db } = fresh();
  const now = Date.now();
  db.prepare("INSERT INTO pending_actions(id,tool,args_json,preview,created_at,expires_at) VALUES('zz1','save_note','{broken','p',?,?)").run(now, now + 60_000);
  const out = await approvePending(env, 'zz1');
  assert.ok(typeof out === 'string' && out.length > 0);
  const row: any = db.prepare("SELECT status FROM pending_actions WHERE id='zz1'").get();
  assert.notEqual(row.status, 'running');
});

test('v5.8.4: Android sources keep the new guards (static check)', () => {
  const dash = readFileSync(new URL('../android/app/src/main/java/com/kira/app/DashActivity.kt', import.meta.url), 'utf8');
  assert.match(dash, /"https", "http", "mailto", "tel"/);
  const pa = readFileSync(new URL('../android/app/src/main/java/com/kira/app/PhoneActions.kt', import.meta.url), 'utf8');
  assert.match(pa, /"wa_new" -> Intent\(Intent\.ACTION_VIEW, Uri\.parse\("https:\/\/wa\.me\/" \+ waDigits\(/);
});
