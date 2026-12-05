// v5.8.7: the prepared phrases must match OfflineBrain word for word, or they would never be played. Static check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../android/app/src/main/java/com/kira/app/', import.meta.url);
const read = (f: string) => readFileSync(new URL(f, dir), 'utf8');

test('v5.8.7: every prepared phrase is a real offline reply', () => {
  const brain = readdirSync(dir).filter((f) => f.startsWith('Offline')).map(read).join('\n');
  const pairs = [...read('VoicePhrases.kt').matchAll(/^ {8}("[^"]*") to ("[^"]*"),$/gm)];
  assert.ok(pairs.length >= 20);
  for (const [, roman, hindi] of pairs) assert.ok(brain.includes(`say(dev, ${roman}, ${hindi})`), roman);
});

test('v5.8.7: saved phrases are checked before the phone voice', () => {
  const s = read('Speaker.kt');
  assert.ok(s.indexOf('VoicePhrases.get(') > 0 && s.indexOf('VoicePhrases.get(') < s.indexOf('(store.fastVoice && !store.voiceLock) || store.hasDevPick()')); // v5.9: a picked phone voice also takes the phone path
});
