// v5.3 hardening: unbiased ids, collision-proof AI cache, hourly housekeeping, pairing counter decay, /health version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { randomId } from '../src/security/auth.ts';
import { housekeeping } from '../src/cron.ts';
import { createPairCode, redeemPairCode } from '../src/app/devices.ts';
import { getSetting, setSetting } from '../src/db.ts';
import { generate } from '../src/ai/provider.ts';
import { VERSION } from '../src/version.ts';
import app from '../src/index.ts';

const DAY = 86_400_000;
const fresh = () => { const { D1, db } = makeDb(); return { env: makeEnv(D1), db }; };

test('v5.3: randomId has the right length, only base-36 characters, and no character is favoured', () => {
  for (const n of [1, 6, 8, 24]) assert.match(randomId(n), new RegExp(`^[0-9a-z]{${n}}$`));
  const counts = new Map<string, number>();
  const N = 36 * 3000;
  for (let i = 0; i < N / 8; i++) for (const ch of randomId(8)) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  assert.equal(counts.size, 36);
  const expected = N / 36;
  // with the old `% 36`, characters 0-3 would sit ~14% above the rest; allow only ordinary noise
  for (const [ch, c] of counts) assert.ok(Math.abs(c - expected) / expected < 0.12, `char ${ch} count ${c} vs ${expected}`);
});

test('v5.3: housekeeping trims old rows, keeps recent and open ones, and runs at most once an hour', async () => {
  const { env, db } = fresh();
  const now = Date.now();
  const ins = (sql: string, ...a: unknown[]) => db.prepare(sql).run(...(a as any[]));
  ins('INSERT INTO audit(ts,tool,level,status) VALUES(?,?,?,?)', now - 100 * DAY, 'old', 'L0', 'ok');
  ins('INSERT INTO audit(ts,tool,level,status) VALUES(?,?,?,?)', now - 1 * DAY, 'new', 'L0', 'ok');
  ins("INSERT INTO outbox(kind,payload,status,created_at) VALUES('a','{}','done',?)", now - 8 * DAY);
  ins("INSERT INTO outbox(kind,payload,status,created_at) VALUES('b','{}','queued',?)", now - 8 * DAY);
  ins("INSERT INTO outbox(kind,payload,status,created_at) VALUES('c','{}','done',?)", now - 1 * DAY);
  ins("INSERT INTO pending_actions(id,tool,args_json,preview,status,created_at,expires_at) VALUES('o1','t','{}','p','done',?,?)", now - 40 * DAY, now - 39 * DAY);
  ins("INSERT INTO pending_actions(id,tool,args_json,preview,status,created_at,expires_at) VALUES('o2','t','{}','p','pending',?,?)", now - 40 * DAY, now + DAY);
  ins("INSERT INTO pending_actions(id,tool,args_json,preview,status,created_at,expires_at) VALUES('o3','t','{}','p','failed',?,?)", now - 2 * DAY, now - DAY);
  ins("INSERT INTO ai_usage(day,provider,calls) VALUES('2020-01-01','gemini',5)");

  assert.equal(await housekeeping(env, now), true);
  const n = (sql: string) => (db.prepare(sql).get() as any).n as number;
  assert.equal(n("SELECT COUNT(*) n FROM audit WHERE tool='old'"), 0);
  assert.equal(n("SELECT COUNT(*) n FROM audit WHERE tool='new'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM outbox WHERE kind='a'"), 0, 'old finished command removed');
  assert.equal(n("SELECT COUNT(*) n FROM outbox WHERE kind='b'"), 1, 'a still-queued command is never removed');
  assert.equal(n("SELECT COUNT(*) n FROM outbox WHERE kind='c'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM pending_actions WHERE id='o1'"), 0);
  assert.equal(n("SELECT COUNT(*) n FROM pending_actions WHERE id='o2'"), 1, 'an open approval is never removed');
  assert.equal(n("SELECT COUNT(*) n FROM pending_actions WHERE id='o3'"), 1, 'recent history stays');
  assert.equal(n("SELECT COUNT(*) n FROM ai_usage WHERE day='2020-01-01'"), 0);

  ins('INSERT INTO audit(ts,tool,level,status) VALUES(?,?,?,?)', now - 100 * DAY, 'old2', 'L0', 'ok');
  assert.equal(await housekeeping(env, now + 30 * 60_000), false, 'second run inside the hour does nothing');
  assert.equal(n("SELECT COUNT(*) n FROM audit WHERE tool='old2'"), 1);
  assert.equal(await housekeeping(env, now + 61 * 60_000), true, 'after an hour it runs again');
  assert.equal(n("SELECT COUNT(*) n FROM audit WHERE tool='old2'"), 0);
});

test('v5.3: old wrong pairing codes do not add up to a lock; five in a row still lock', async () => {
  const { env } = fresh();
  for (let i = 0; i < 4; i++) assert.equal(await redeemPairCode(env, 'WRONGCODE', 'x'), null);
  assert.equal(await getSetting(env, 'pair_fails'), '4');
  // those mistakes are now "old" (more than 10 minutes ago): the next wrong code starts from 1, not 5
  await setSetting(env, 'pair_fail_at', String(Date.now() - 11 * 60_000));
  assert.equal(await redeemPairCode(env, 'WRONGCODE', 'x'), null);
  assert.equal(await getSetting(env, 'pair_fails'), '1');
  assert.ok(Number((await getSetting(env, 'pair_lock')) ?? 0) < Date.now(), 'not locked');
  assert.ok(await redeemPairCode(env, await createPairCode(env), 'phone'), 'a right code still works');
  // five quick wrong codes lock it
  for (let i = 0; i < 5; i++) await redeemPairCode(env, 'WRONGCODE', 'x');
  assert.ok(Number((await getSetting(env, 'pair_lock')) ?? 0) > Date.now(), 'locked');
});

test('v5.3: two different prompts never share a cached AI answer', async () => {
  const { env } = fresh();
  const stub = stubFetch({ 'generativelanguage.googleapis.com': (url: string) => ({ candidates: [{ content: { parts: [{ text: 'A' + Math.random() }] } }] }) });
  try {
    const e = { ...env, GEMINI_API_KEY: 'k' } as typeof env;
    const q = (t: string) => generate(e, { system: 's', messages: [{ role: 'user', content: t }], tier: 'fast', cache: true });
    const a1 = await q('hello'), a2 = await q('hello'), b = await q('hellp');
    assert.equal(a1.text, a2.text); assert.ok(a2.provider.endsWith('+cache'));
    assert.notEqual(b.text, a1.text); assert.ok(!b.provider.endsWith('+cache'));
  } finally { stub.restore?.(); }
});

test('v5.3: /health reports the version and the landing headers are set', async () => {
  const { env } = fresh();
  const r = await app.fetch(new Request('https://kira.test/health'), env, { waitUntil() {}, passThroughOnException() {} } as any);
  const j: any = await r.json();
  assert.equal(j.ok, true); assert.equal(j.version, VERSION); assert.equal(j.phase, undefined);
  const hdr = (await import('node:fs')).readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.match(hdr, /^\/\*\n\s+X-Content-Type-Options: nosniff/);
});
