import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSensitive, redact, isBlockedMail } from '../src/security/filter.ts';

test('OTP and bank text is sensitive', () => {
  assert.equal(isSensitive('Your OTP is 482913, do not share'), true);
  assert.equal(isSensitive('password: hunter22'), true);
  assert.equal(isSensitive('A/c 1234 debited Rs 500 via UPI'), true);
  assert.equal(isSensitive('kal 4 baje meeting hai'), false);
});
test('redact masks codes, card numbers, upi ids', () => {
  assert.equal(redact('OTP 482913 use karo').includes('482913'), false);
  assert.equal(redact('card 4111 1111 1111 1111').includes('4111'), false);
  assert.equal(redact('pay me at boss@okaxis').includes('boss@okaxis'), false);
  assert.equal(redact('namaste Boss'), 'namaste Boss');
});
test('blocked mail', () => {
  assert.equal(isBlockedMail('Your verification code', 'x@y.com', '123456'), true);
  assert.equal(isBlockedMail('Lunch?', 'friend@y.com', 'kal milte hain'), false);
});
