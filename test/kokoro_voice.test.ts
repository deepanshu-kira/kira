// v5.12: KIRA own voice = Kokoro (4 Hindi + English voices). Static checks on the Kotlin source and the setup script (Kotlin logic itself: scripts/offline-selftest.kt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-ignore (plain .mjs script)
import { pickModel, keepVoiceFile } from '../scripts/setup-voice.mjs';

const dir = '../android/app/src/main/java/com/kira/app/';
const rd = (f: string) => readFileSync(new URL(dir + f, import.meta.url), 'utf8');
const own = rd('OwnVoice.kt'), speaker = rd('Speaker.kt'), main = rd('MainActivity.kt'), store = rd('Store.kt'), voices = rd('KokoroVoices.kt'), prep = rd('SpeechPrep.kt');
const balanced = (s: string) => { let d = 0; for (const ch of s.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/\/\/.*$/gm, '')) { if (ch === '{') d++; if (ch === '}') d--; if (d < 0) return false; } return d === 0; };

test('voice setup: Kokoro int8 multi-lang is the default model, only English+Hindi data goes into the APK', () => {
  assert.equal(pickModel(['kokoro-multi-lang-v1_0.tar.bz2', 'kokoro-int8-multi-lang-v1_0.tar.bz2', 'vits-piper-hi_IN-priyamvada-medium.tar.bz2'], ''), 'kokoro-int8-multi-lang-v1_0.tar.bz2');
  assert.equal(pickModel(['vits-piper-hi_IN-priyamvada-medium.tar.bz2'], ''), null); // never silently falls back to the old voice
  assert.equal(keepVoiceFile('model.int8.onnx', true), true);
  assert.equal(keepVoiceFile('voices.bin', true), true);
  assert.equal(keepVoiceFile('lexicon-us-en.txt', true), true);
  assert.equal(keepVoiceFile('espeak-ng-data/hi_dict', true), true);
  assert.equal(keepVoiceFile('espeak-ng-data/en_dict', true), true);
  assert.equal(keepVoiceFile('espeak-ng-data/ru_dict', true), false);
  assert.equal(keepVoiceFile('espeak-ng-data/phondata', true), true);
  assert.equal(keepVoiceFile('lexicon-zh.txt', true), false);
  assert.equal(keepVoiceFile('dict/jieba.dict.utf8', true), false);
});

test('kokoro voices: the four Hindi voices are 31-34, ids and numbers are unique', () => {
  for (const [id, sid] of [['hf_alpha', 31], ['hf_beta', 32], ['hm_omega', 33], ['hm_psi', 34]]) assert.match(voices, new RegExp(`V\\("${id}", ${sid}, true`));
  const ids = [...voices.matchAll(/V\("(\w+)", (\d+),/g)];
  assert.equal(new Set(ids.map((m) => m[1])).size, ids.length);
  assert.equal(new Set(ids.map((m) => m[2])).size, ids.length);
});

test('own voice: Kokoro pack, voice per language, speed, cache tag and warm-up exist', () => {
  assert.match(own, /voices\.bin/); assert.match(own, /fun warmUp\(/); assert.match(own, /fun cacheTag\(/); assert.match(own, /fun chunks\(/);
  assert.match(own, /SherpaBridge\.generate\(t, v\?\.sid \?: 0, speed\)/);
  assert.match(own, /top\.contains\("voices\.bin"\)/); // an old Piper pack on the phone is replaced once by the built-in Kokoro pack
  assert.match(store, /var kokoroHi/); assert.match(store, /var kokoroEn/); assert.match(store, /var ownSpeed/);
  assert.match(prep, /fun numbers\(/); assert.match(prep, /fun chunks\(/);
});

test('speaker: own voice plays gapless on one AudioTrack and onDone waits until it has really played', () => {
  assert.match(speaker, /private fun playOwn\(/); assert.match(speaker, /private fun drainOwn\(/); assert.match(speaker, /private fun finishStream\(/);
  assert.match(speaker, /if \(job\.own\) playOwn\(data, job\.rate, g\)/);
  assert.match(speaker, /drainOwn\(g\) \/\/ v5\.12/); // phone-voice fallback never overlaps queued sound
  assert.match(speaker, /OwnVoice\.chunks\(clean, first\)/);
  assert.match(speaker, /cachePut\(job\.text, o\.first, o\.second, ownTag\)/);
  assert.match(main, /kokoroPicker\(hindi\)/); assert.match(main, /OwnVoice\.warmUp\(this\)/);
});

test('kotlin: braces balanced in every edited file', () => {
  for (const [n, s] of Object.entries({ own, speaker, main, store, voices, prep })) assert.ok(balanced(s), n);
});

test('repo stays small: voice, engine and build folders are git-ignored and the APK build downloads them', () => {
  const ig = readFileSync(new URL('../.gitignore', import.meta.url), 'utf8');
  for (const p of ['android/app/src/main/assets/voice/', 'android/app/src/main/jniLibs/', 'android/app/src/sherpa/kotlin/com/k2fsa/']) assert.ok(ig.includes(p), p);
  const wf = readFileSync(new URL('../.github/workflows/android.yml', import.meta.url), 'utf8');
  assert.match(wf, /node scripts\/setup-voice\.mjs/);
});
