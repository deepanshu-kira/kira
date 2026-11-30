import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encrypt, decrypt } from '../src/security/crypto.ts';
import { extractBody, decodeB64Url, headerMap } from '../src/google/util.ts';
import { istDayRange } from '../src/lib/time.ts';

const key = Buffer.alloc(32, 7).toString('base64');
const b64u = (s: string) => Buffer.from(s).toString('base64url');

test('encrypt/decrypt roundtrip, random iv, tamper fails', async () => {
  const a = await encrypt(key, 'refresh-token-xyz');
  const b = await encrypt(key, 'refresh-token-xyz');
  assert.notEqual(a, b);
  assert.equal(await decrypt(key, a), 'refresh-token-xyz');
  await assert.rejects(decrypt(key, a.slice(0, -4) + 'AAAA'));
  await assert.rejects(encrypt(Buffer.alloc(8).toString('base64'), 'x'));
});
test('extractBody prefers plain and handles nested html-only', () => {
  const multi = { mimeType: 'multipart/alternative', parts: [
    { mimeType: 'text/html', body: { data: b64u('<p>HTML</p>') } },
    { mimeType: 'text/plain', body: { data: b64u('Plain hello') } } ] };
  assert.equal(extractBody(multi), 'Plain hello');
  const htmlOnly = { mimeType: 'multipart/mixed', parts: [{ mimeType: 'multipart/alternative', parts: [
    { mimeType: 'text/html', body: { data: b64u('<style>x{}</style><p>Namaste&nbsp;<b>Boss</b></p>') } }] }] };
  assert.equal(extractBody(htmlOnly), 'Namaste Boss');
  assert.equal(decodeB64Url(b64u('हिन्दी')), 'हिन्दी');
});
test('headerMap lowercases', () => assert.equal(headerMap([{ name: 'Subject', value: 'Hi' }]).subject, 'Hi'));
test('istDayRange: 2026-11-30 22:00 UTC is already Dec 1 in IST', () => {
  const r = istDayRange(0, 1, new Date(Date.UTC(2026, 10, 30, 22, 0)));
  assert.equal(new Date(r.from).toISOString(), '2026-11-30T18:30:00.000Z');
  assert.equal(r.to - r.from, 86_400_000);
});
