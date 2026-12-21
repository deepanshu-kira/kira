import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanVoice, savedVoice, VOICE_DEFAULTS } from '../src/app/voiceprefs.ts';
import { setSetting } from '../src/db.ts';
import { makeDb, makeEnv } from './helpers.ts';

test('voice settings: only known keys, clamped, and nothing saved means no override', async () => {
  assert.deepEqual(cleanVoice('reel', { voice: 'Nobody', speed: 9, pitch: -9, pause: 'x', other: 1 }), { speed: 1.15, pitch: -3 });
  assert.deepEqual(cleanVoice('short', VOICE_DEFAULTS.short), VOICE_DEFAULTS.short);
  const db: any = makeDb(), env = makeEnv(db.D1 ?? db);
  assert.deepEqual(await savedVoice(env, 'reel'), {});
  await setSetting(env, 'voice_reel', '{"voice":"Kore","speed":1.1}');
  assert.deepEqual(await savedVoice(env, 'reel'), { voice: 'Kore', speed: 1.1 });
});
