// v5.7 Android: sentence-by-sentence server voice + slow-server watchdog. Static checks on the Kotlin source (no Kotlin compiler in CI; run scripts/android-check.sh for the real compile).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dir = '../android/app/src/main/java/com/kira/app/';
const speaker = readFileSync(new URL(dir + 'Speaker.kt', import.meta.url), 'utf8');
const main = readFileSync(new URL(dir + 'MainActivity.kt', import.meta.url), 'utf8');
const api = readFileSync(new URL(dir + 'Api.kt', import.meta.url), 'utf8');
const balanced = (s: string) => { let d = 0; for (const ch of s.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/\/\/.*$/gm, '')) { if (ch === '{') d++; if (ch === '}') d--; if (d < 0) return false; } return d === 0; };

test('android voice: braces are balanced in every edited Kotlin file', () => {
  for (const [n, s] of Object.entries({ speaker, main, api })) assert.ok(balanced(s), n + ' braces');
});

test('android voice: server voice streams per sentence, in order, with a per-sentence phone-voice fallback', () => {
  assert.match(speaker, /fun streamBegin\(server: Boolean = false\)/);
  assert.match(speaker, /Executors\.newSingleThreadExecutor/); // one player thread = sentences never overlap or reorder
  assert.match(speaker, /Api\.call\(ctx, "POST", "\/tts"/);
  assert.match(speaker, /SERVER_VOICE_WAIT_MS/); // a slow /tts never blocks the answer: the phone's voice takes over
  assert.match(speaker, /speakOnDevice\(job\.text, g\)/);
  assert.match(speaker, /startsWith\("f"\)/); // fallback utterance ids are released before the old "s" streaming logic
  assert.match(speaker, /finish: Boolean = true/); // a sentence ending must not call onDone; only the last one does (jobFinished)
  assert.match(speaker, /if \(g == gen && finish\) done\(\)/);
});

test('android chat: speaks while writing with BOTH voices, and the watchdog cancels a stream with no first word', () => {
  assert.match(main, /val canStream = store\.voiceOn\n/);
  assert.match(main, /speaker\.streamBegin\(serverVoice\)/);
  assert.match(main, /SLOW_ANSWER_MS = 10_000L/); assert.match(main, /SLOW_TOOL_MS = 25_000L/);
  assert.match(main, /callRef\.get\(\)\?\.cancel\(\)/);
  assert.match(main, /gotAnswer\.set\(true\)/);
  assert.match(main, /toolSeen\.set\(true\)/); // a running tool gets more time: its action may already have happened on the server
  const at = main.indexOf('if (timedOut.get() && fin == null)');
  assert.ok(at > 0 && at < main.indexOf('Api.call(this, "POST", "/chat", body)'), 'offline answer comes before the plain /chat retry');
  assert.match(main.slice(at, at + 400), /offlineReply\(text(, serverSlow = true)?\)/);
});

test('android api: stream() hands the Call to the caller so it can be cancelled', () => {
  assert.match(api, /onCall: \(\(okhttp3\.Call\) -> Unit\)\? = null, onEvent/);
  assert.match(api, /onCall\?\.invoke\(call\)/);
});
