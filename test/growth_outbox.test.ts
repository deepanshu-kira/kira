import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv } from './helpers.ts';
import { flushReport, telegramState } from '../src/growth/run.ts';
import { getSetting, setSetting } from '../src/db.ts';

test('growth: a report that did not reach Telegram stays and goes out on a later tick', async () => {
  const env = makeEnv(makeDb().D1, { TELEGRAM_BOT_TOKEN: 't', OWNER_CHAT_ID: '1' });
  await setSetting(env, 'growth_outbox', JSON.stringify({ text: 'report', tries: 0 }));
  const real = globalThis.fetch;
  try {
    globalThis.fetch = (async () => { throw new Error('Too many subrequests'); }) as typeof fetch;
    assert.equal(await flushReport(env), false);
    assert.equal(await telegramState(env), 'waiting');
    globalThis.fetch = (async () => new Response('{"ok":true}')) as typeof fetch;
    assert.equal(await flushReport(env), true);
    assert.equal(await getSetting(env, 'growth_outbox'), '');
    assert.equal(await telegramState(env), 'sent');
  } finally { globalThis.fetch = real; }
});
