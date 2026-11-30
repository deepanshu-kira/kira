import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateArgs } from '../src/lib/validate.ts';
import { mergeTurns } from '../src/ai/turns.ts';
import { parseModelJson } from '../src/brain/parse.ts';
import { istDateKey } from '../src/lib/time.ts';
import { safeEqual } from '../src/security/auth.ts';

const schema = { id: { type: 'number', required: true }, t: { type: 'string', maxLen: 5 } } as const;

test('validateArgs', () => {
  assert.deepEqual(validateArgs(schema as any, { id: '7', junk: 1 }), { ok: true, value: { id: 7 } });
  assert.equal(validateArgs(schema as any, {}).ok, false);
  assert.equal(validateArgs(schema as any, { id: 1, t: 'toolong' }).ok, false);
});
test('mergeTurns starts with user and alternates', () => {
  const m = mergeTurns([{ role: 'assistant', content: 'a' }, { role: 'user', content: 'u1' }, { role: 'user', content: 'u2' }]);
  assert.deepEqual(m, [{ role: 'user', content: 'u1\n\nu2' }]);
});
test('parseModelJson handles fences, tools and garbage', () => {
  const ok = parseModelJson('```json\n{"say":"hi","tool":{"name":"get_time"},"remember":["x",1]}\n```');
  assert.equal(ok.say, 'hi'); assert.equal(ok.tool?.name, 'get_time'); assert.deepEqual(ok.remember, ['x']);
  assert.equal(parseModelJson('plain words').say, 'plain words');
});
test('IST date key rolls over at 18:30 UTC', () => {
  assert.equal(istDateKey(new Date(Date.UTC(2026, 10, 30, 19, 0))), '2026-12-01');
});
test('safeEqual', async () => {
  assert.equal(await safeEqual('abc', 'abc'), true);
  assert.equal(await safeEqual('abc', 'abd'), false);
});
