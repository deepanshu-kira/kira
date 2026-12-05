// v5.8.3: pairing that is easier to get right: unambiguous codes, a lock is lifted by a new code, the lock is reported as a lock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPairCode, pairLockLeftMs, redeemPairCode } from '../src/app/devices.ts';
import { makeDb, makeEnv } from './helpers.ts';
const fresh = () => { const { D1, db } = makeDb(); return { env: makeEnv(D1), db }; };

test('v5.8.3: pairing codes never contain 0, O, 1, I or L', async () => {
  const { env } = fresh();
  for (let i = 0; i < 40; i++) assert.match(await createPairCode(env), /^[A-HJKMNP-Z2-9]{8}$/);
});

test('v5.8.3: a code typed with spaces, dashes or lowercase still works', async () => {
  const { env } = fresh();
  const code = await createPairCode(env);
  const typed = (code.slice(0, 4) + ' - ' + code.slice(4)).toLowerCase();
  assert.match(String(await redeemPairCode(env, typed, 'phone')), /^[0-9a-f]{64}$/);
});

test('v5.8.3: five wrong codes lock pairing, and asking for a new code lifts the lock', async () => {
  const { env } = fresh();
  for (let i = 0; i < 5; i++) await redeemPairCode(env, 'WRONGCODE', 'x');
  assert.ok((await pairLockLeftMs(env)) > 0, 'locked');
  const code = await createPairCode(env); // only Boss can ask for this
  assert.equal(await pairLockLeftMs(env), 0, 'lock lifted');
  assert.ok(await redeemPairCode(env, code, 'phone'), 'the new code works at once');
});
