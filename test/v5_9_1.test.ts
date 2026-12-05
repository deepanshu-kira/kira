// v5.9.1: wake word in noise, music hush/restore, alarm dismiss. Static checks on the Android sources (Kotlin is not compiled here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dir = new URL('../android/app/src/main/java/com/kira/app/', import.meta.url);
const kt = (f: string) => readFileSync(new URL(f, dir), 'utf8');

test('v5.9.1: segmenter gives up on endless "speech" and re-learns the noise level', () => {
  const d = kt('WakeDsp.kt');
  assert.match(d, /if \(tooLong && over > 60\)/);
  assert.match(d, /floor = max\(floor, ema\)/);
  assert.match(d, /if \(!tooLong\) seg\.add\(h\) else over\+\+/); // the buffer stops growing
  assert.match(d, /val noiseDb/);
});

test('v5.9.1: detector uses the echo canceller and and tells the service when it resumes', () => {
  const w = kt('WakeDetector.kt');
  assert.match(w, /AcousticEchoCanceler/);
  assert.match(w, /onResume\?\.invoke\(\)/);
});

test('v5.9.1: music is stopped on wake and restored afterwards, but never against an explicit command', () => {
  const m = kt('MicService.kt'), c = kt('MediaCtl.kt'), p = kt('PhoneActions.kt');
  assert.match(m, /MediaCtl\.hush\(this\)/);
  assert.match(m, /MediaCtl\.restore\(applicationContext\)/);
  assert.match(c, /fun forget\(\)/);
  assert.match(p, /MediaCtl\.forget\(\)/);
});

test('v5.9.1: alarm dismiss only presses a ringing alarm, never the quiet "next alarm" notification', () => {
  const a = kt('AlarmCtl.kt'), b = kt('OfflineBrain.kt'), l = kt('WaListener.kt');
  assert.match(a, /fullScreenIntent != null/);
  assert.match(a, /upcoming\|next/);
  assert.match(l, /AlarmCtl\.onPosted/);
  assert.match(b, /alarmStopRoute\(ctx, t, dev\)\s*\n\s*\?: timeRoute/);
  assert.match(b, /K_M_PLAY = OText\.k\([^)]*"on"/);
});

test('v5.9.2: fewer self-wakes: second take must agree, voice must be 10 dB above the room, no automatic Easy mode', () => {
  const d = kt('WakeDsp.kt'), w = kt('WakeDetector.kt'), m = kt('MainActivity.kt'), st = kt('Store.kt');
  assert.match(d, /second < limit \* 1\.3f/);
  assert.match(w, /seg\.noiseDb \+ 10\.0/);
  assert.doesNotMatch(w, /1\.15f/);
  assert.doesNotMatch(m, /store\.wakeSens = 1\.25f/);
  assert.match(st, /wakeSensMig592/);
});

test('v5.9.3: mic on/off clashes: stray resume is ignored, release is awaited, wake works when the app is already open, no self-hearing', () => {
  const w = kt('WakeDetector.kt'), m = kt('MicService.kt'), a = kt('MainActivity.kt'), sp = kt('Speaker.kt');
  assert.match(w, /if \(ms <= 0L\) \{ if \(pausedUntil > now\) pausedUntil = now \+ 800; return \}/);
  assert.match(w, /micHeld/);
  assert.match(w, /Speaker\.speakingNow\(\)/);
  assert.match(w, /t\.join\(350\)/);
  assert.match(sp, /fun speakingNow\(\)/);
  assert.match(a, /private fun handleAsked\(\)/);
  assert.match(a, /onNewIntent\(i: Intent\) \{ super\.onNewIntent\(i\); intent = i; if \(visible\) handleAsked\(\) \}/);
  assert.match(a, /core\.postDelayed\(pauseStop, 700\)/);
  assert.doesNotMatch(a, /store\.wakeSens = opts\[i\]\.second; toast\("Save ho gaya"\); if \(MicService/);
  assert.match(m, /lock\?\.release\(\)/);
  assert.match(m, /tg\.release\(\)/);
});

test('v5.9.4 audit: matching off the audio thread, early-abandon DTW, dead-mic recovery, safe foreground start, Live and Meeting mic guards', () => {
  const d = kt('WakeDsp.kt'), w = kt('WakeDetector.kt'), m = kt('MicService.kt'), l = kt('LiveClient.kt'), g = kt('MeetingRecorder.kt');
  assert.match(d, /rowMin > cutoff \* \(n \+ m\)/);
  assert.match(d, /WakeDsp\.dtw\(f, t, limit \* 1\.3f\)/);
  assert.match(w, /ThreadPoolExecutor/);
  assert.match(w, /THREAD_PRIORITY_URGENT_AUDIO/);
  assert.match(w, /if \(\+\+errs >= 15\)/);
  assert.match(m, /onDead/);
  assert.match(m, /catch \(e: Exception\) \{ stopSelf\(\); return START_NOT_STICKY \}/);
  assert.match(l, /r\.state != AudioRecord\.STATE_INITIALIZED/);
  assert.match(l, /if \(\+\+errs > 30\) break/);
  assert.match(g, /if \(fails >= 25\)/);
});
