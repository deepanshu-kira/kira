// v5.13: Edge TTS (free Microsoft voices), the Kokoro / own-voice removal, and the MP3 reply path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { makeDb, makeEnv } from './helpers.ts';
import { resetEdgeBlock, EDGE_VOICES, isEdgeVoice, secMsGec, buildSsml, audioOfFrame, configMessage, ssmlMessage, EDGE_FORMAT } from '../src/app/edge.ts';
import { parsePick, synthesize, voiceStatus } from '../src/app/tts.ts';

test('edge catalog: Swara + Madhur (Hindi), Neerja + Prabhat (English), both genders', () => {
  const n = EDGE_VOICES.map((v) => v[0]);
  assert.deepEqual(n, ['hi-IN-SwaraNeural', 'hi-IN-MadhurNeural', 'en-IN-NeerjaNeural', 'en-IN-PrabhatNeural']);
  assert.equal(EDGE_VOICES.find((v) => v[0] === 'hi-IN-SwaraNeural')![1], 'f');
  assert.equal(EDGE_VOICES.find((v) => v[0] === 'hi-IN-MadhurNeural')![1], 'm');
  assert.ok(isEdgeVoice('hi-IN-SwaraNeural')); assert.ok(!isEdgeVoice('hi-IN-Evil'));
});

test('parsePick: edge takes only Edge voice names; Gemini/Chirp rules unchanged', () => {
  assert.deepEqual(parsePick('edge', 'hi-IN-MadhurNeural', 'hi', 'x'), { engine: 'edge', voice: 'hi-IN-MadhurNeural', lang: 'hi' });
  assert.deepEqual(parsePick('edge', 'en-IN-NeerjaNeural', undefined, 'hello'), { engine: 'edge', voice: 'en-IN-NeerjaNeural', lang: 'en' });
  assert.equal(parsePick('edge', 'Kore', 'hi', 'x'), null);
  assert.equal(parsePick('chirp', 'hi-IN-SwaraNeural', 'hi', 'x'), null);
  assert.deepEqual(parsePick('chirp', 'Kore', 'hi', 'x'), { engine: 'chirp', voice: 'Kore', lang: 'hi' });
});

test('Sec-MS-GEC v2: <16 hex>-<64 hex>, same inside one 5-minute window, different in the next', async () => {
  const a = await secMsGec(1_800_000_000_000);
  assert.match(a, /^[0-9A-F]{16}-[0-9A-F]{64}$/);
  const start = 1_800_000_000_000 - ((1_800_000_000 + 11644473600) % 300) * 1000; // start of a window
  assert.equal(await secMsGec(start + 1000), await secMsGec(start + 299_000));
  assert.notEqual(await secMsGec(start + 1000), await secMsGec(start + 301_000));
});

test('SSML: voice, language, and XML-escaped text (nothing in the text can break the request)', () => {
  const s = buildSsml(`a < b & "c" 'd' > e`, 'hi-IN-SwaraNeural', '+6%', '+0Hz');
  assert.match(s, /xml:lang='hi-IN'/); assert.match(s, /<voice name='hi-IN-SwaraNeural'>/); assert.match(s, /rate='\+6%'/);
  assert.ok(s.includes('a &lt; b &amp; &quot;c&quot; &apos;d&apos; &gt; e'));
  assert.ok(!buildSsml('x\u0007y', 'en-IN-NeerjaNeural').includes('\u0007'));
  assert.match(buildSsml('hi', 'en-IN-PrabhatNeural'), /xml:lang='en-IN'/);
});

test('messages: config asks for 24 kHz mono MP3; ssml message carries the request id', () => {
  assert.match(configMessage(), /Path:speech\.config/); assert.ok(configMessage().includes(EDGE_FORMAT));
  assert.match(ssmlMessage('abc123', '<speak/>'), /^X-RequestId:abc123\r\n[\s\S]*Path:ssml\r\n\r\n<speak\/>$/);
});

test('audio frames: only Path:audio frames give sound, header length is respected', () => {
  const frame = (head: string, body: number[]) => { const h = new TextEncoder().encode(head); return new Uint8Array([h.length >> 8, h.length & 255, ...h, ...body]); };
  assert.deepEqual([...audioOfFrame(frame('X-RequestId:1\r\nPath:audio\r\n', [1, 2, 3]))!], [1, 2, 3]);
  assert.equal(audioOfFrame(frame('X-RequestId:1\r\nPath:turn.start\r\n', [1, 2])), null);
  assert.equal(audioOfFrame(new Uint8Array([0])), null);
  assert.equal(audioOfFrame(new Uint8Array([0, 200, 1, 2])), null); // header longer than the frame
});

test('synthesize with an edge pick (reset block first): no Edge socket (refused) = null; voiceStatus says edge needs no key', async () => {
  resetEdgeBlock();
  const { D1 } = makeDb(); const env = makeEnv(D1, {} as any);
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response('no', { status: 403 })) as typeof fetch;
  try { assert.equal(await synthesize(env, 'नमस्ते बॉस', undefined, { engine: 'edge', voice: 'hi-IN-SwaraNeural', lang: 'hi' }), null); assert.match((await import('../src/app/edge.ts')).edgeLastError, /403/); }
  finally { globalThis.fetch = real; }
  assert.equal((await voiceStatus(env)).edge, true);
});

const dir = new URL('../android/app/src/main/java/com/kira/app/', import.meta.url);
const kt = (n: string) => readFileSync(new URL(n, dir), 'utf8');

test('Kokoro / own voice / sherpa: files and references are gone', () => {
  for (const f of ['OwnVoice.kt', 'KokoroVoices.kt', 'SpeechPrep.kt']) assert.ok(!existsSync(new URL(f, dir)), f);
  assert.ok(!existsSync(new URL('../android/app/src/sherpa', dir.href.replace('java/com/kira/app/', '')))); 
  for (const f of readdirSync(dir)) if (f.endsWith('.kt')) assert.doesNotMatch(kt(f), /OwnVoice|KokoroVoices|SpeechPrep|SherpaBridge|ownVoice|kokoro/i, f);
  assert.ok(!existsSync(new URL('../scripts/setup-voice.mjs', import.meta.url)));
  assert.doesNotMatch(readFileSync(new URL('../android/app/build.gradle.kts', import.meta.url), 'utf8'), /sherpa/i);
  assert.doesNotMatch(readFileSync(new URL('../package.json', import.meta.url), 'utf8'), /voice:/);
});

test('android: Edge voices in the catalog match the server, MP3 is decoded on the phone', () => {
  const names = [...kt('VoiceCatalog.kt').matchAll(/V\("([a-z]{2}-IN-[A-Za-z]+)", (true|false)/g)].map((m) => m[1]);
  assert.deepEqual(names, EDGE_VOICES.map((v) => v[0]));
  assert.match(kt('Store.kt'), /startsWith\("edge:"\)/);
  assert.match(kt('TtsAudio.kt'), /decodeMp3/); assert.match(kt('TtsAudio.kt'), /optString\("mp3"\)/);
  assert.match(kt('Speaker.kt'), /TtsAudio\.fromJson\(r\.json\)/);
  assert.match(kt('MainActivity.kt'), /voiceGroup\(hindi, "edge"\)/);
  const balanced = (s: string) => { let d = 0; for (const ch of s.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/\/\/.*$/gm, '')) { if (ch === '{') d++; if (ch === '}') d--; if (d < 0) return false; } return d === 0; };
  for (const f of ['Speaker.kt', 'MainActivity.kt', 'Store.kt', 'TtsAudio.kt', 'VoiceCatalog.kt']) assert.ok(balanced(kt(f)), f + ' braces');
});

test('android: every Store member the other Kotlin files use really exists (a bad cut once removed voiceFor)', () => {
  const store = kt('Store.kt');
  const defs = new Set([...store.matchAll(/(?:var|val|fun)\s+(\w+)/g)].map((m) => m[1]));
  const used = new Set<string>();
  for (const f of readdirSync(dir)) if (f.endsWith('.kt')) for (const m of kt(f).matchAll(/\b[sS]tore\.(\w+)/g)) used.add(m[1]);
  assert.deepEqual([...used].filter((u) => !defs.has(u)), []);
  assert.match(store, /fun voiceFor\(hindi: Boolean\)/); assert.match(store, /fun setVoiceFor\(/);
});
