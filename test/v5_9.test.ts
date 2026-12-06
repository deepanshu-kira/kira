// v5.9: pick a voice per language (Gemini or Chirp 3 HD) from the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { VOICE_CATALOG, parsePick, synthesize, voiceStatus, chirpUsed } from '../src/app/tts.ts';

const wav = () => {
  const pcm = new Uint8Array(480); const h = new Uint8Array(44);
  const dv = new DataView(h.buffer); const w = (o: number, s: string) => [...s].forEach((c, i) => h[o + i] = c.charCodeAt(0));
  w(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, 24000, true); dv.setUint32(28, 48000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, pcm.length, true);
  const all = new Uint8Array(44 + pcm.length); all.set(h); all.set(pcm, 44);
  return btoa(String.fromCharCode(...all));
};

test('catalog: 30 unique voices, both genders', () => {
  assert.equal(VOICE_CATALOG.length, 30);
  assert.equal(new Set(VOICE_CATALOG.map((v) => v[0])).size, 30);
  assert.ok(VOICE_CATALOG.some((v) => v[1] === 'f') && VOICE_CATALOG.some((v) => v[1] === 'm'));
});

test('parsePick: only catalog names, language from the app or from the script', () => {
  assert.deepEqual(parsePick('chirp', 'Kore', 'hi', 'x'), { engine: 'chirp', voice: 'Kore', lang: 'hi' });
  assert.deepEqual(parsePick('gemini', 'Aoede', undefined, 'नमस्ते'), { engine: 'gemini', voice: 'Aoede', lang: 'hi' });
  assert.deepEqual(parsePick('gemini', 'Aoede', undefined, 'hello'), { engine: 'gemini', voice: 'Aoede', lang: 'en' });
  assert.equal(parsePick('chirp', 'Nobody', 'hi', 'x'), null);
  assert.equal(parsePick('evil', 'Kore', 'hi', 'x'), null);
  assert.equal(parsePick(undefined, undefined, undefined, 'x'), null);
});

test('Chirp: right voice name per language, counted in characters, stops at the monthly cap', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, { GOOGLE_TTS_KEY: 'g', CHIRP_MONTHLY_CAP: '30' } as any);
  const bodies: any[] = [];
  const f = stubFetch({ 'texttospeech.googleapis.com': (_u: string) => ({ audioContent: wav() }) });
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: any, init?: any) => { if (init?.body) bodies.push(JSON.parse(init.body)); return real(u, init); }) as typeof fetch;
  try {
    const hi = await synthesize(env, 'नमस्ते बॉस', undefined, { engine: 'chirp', voice: 'Kore', lang: 'hi' });
    assert.ok(hi && hi.rate === 24000 && hi.pcm.length > 0);
    assert.equal(bodies[0].voice.name, 'hi-IN-Chirp3-HD-Kore');
    assert.equal(bodies[0].voice.languageCode, 'hi-IN');
    const en = await synthesize(env, 'Hello boss', undefined, { engine: 'chirp', voice: 'Aoede', lang: 'en' });
    assert.ok(en);
    assert.equal(bodies[1].voice.name, 'en-IN-Chirp3-HD-Aoede');
    assert.equal(await chirpUsed(env), 'नमस्ते बॉस'.length + 'Hello boss'.length);
    // 19 of 30 used: a 20-character sentence no longer fits, so nothing is asked from Google
    const n = bodies.length;
    assert.equal(await synthesize(env, 'x'.repeat(20), undefined, { engine: 'chirp', voice: 'Kore', lang: 'en' }), null);
    assert.equal(bodies.length, n);
  } finally { f.restore(); }
});

test('Chirp without a key gives null (the app then follows its Voice lock rule)', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, { GEMINI_API_KEY: 'k' } as any);
  assert.equal(await synthesize(env, 'hello', undefined, { engine: 'chirp', voice: 'Kore', lang: 'en' }), null);
});

test('Gemini pick uses the picked voice instead of the persona voice', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, { GEMINI_API_KEY: 'k' } as any);
  const seen: any[] = [];
  const f = stubFetch({ 'generativelanguage.googleapis.com': (_u: string) => ({ steps: [{ content: [{ type: 'audio', data: wav(), mime_type: 'audio/wav' }] }] }) });
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: any, init?: any) => { if (init?.body) seen.push(JSON.parse(init.body)); return real(u, init); }) as typeof fetch;
  try {
    const r = await synthesize(env, 'hello', 'jarvis', { engine: 'gemini', voice: 'Leda', lang: 'en' });
    assert.ok(r);
    assert.equal(seen[0].generation_config.speech_config[0].voice, 'Leda');
  } finally { f.restore(); }
});

test('voiceStatus: which engines are ready', async () => {
  const { D1 } = makeDb();
  assert.deepEqual(await voiceStatus(makeEnv(D1, { GEMINI_API_KEY: 'k' } as any)), { gemini: true, chirp: false, chirp_left: 900000 });
  const s = await voiceStatus(makeEnv(D1, { GOOGLE_TTS_KEY: 'g' } as any));
  assert.equal(s.chirp, true);
});

// ---- Android (static checks on the Kotlin source: no Kotlin compiler in CI)
import { readFileSync } from 'node:fs';
const kt = (n: string) => readFileSync(new URL('../android/app/src/main/java/com/kira/app/' + n, import.meta.url), 'utf8');
const balanced = (s: string) => { let d = 0; for (const ch of s.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/\/\/.*$/gm, '')) { if (ch === '{') d++; if (ch === '}') d--; if (d < 0) return false; } return d === 0; };

test('android v5.9: Kotlin catalog has the same 30 names as the server', () => {
  const names = [...kt('VoiceCatalog.kt').matchAll(/V\("([A-Za-z]+)", (true|false)/g)].map((m) => m[1]);
  assert.deepEqual([...names].sort(), VOICE_CATALOG.map((v) => v[0]).sort());
  const fem = [...kt('VoiceCatalog.kt').matchAll(/V\("([A-Za-z]+)", true/g)].map((m) => m[1]).sort();
  assert.deepEqual(fem, VOICE_CATALOG.filter((v) => v[1] === 'f').map((v) => v[0]).sort());
});

test('android v5.9: voice is picked per language, saved, and used sentence by sentence', () => {
  const store = kt('Store.kt'), speaker = kt('Speaker.kt'), main = kt('MainActivity.kt');
  for (const [n, s] of Object.entries({ store, speaker, main, cat: kt('VoiceCatalog.kt') })) assert.ok(balanced(s), n + ' braces');
  assert.match(store, /var voiceHi: String/); assert.match(store, /var voiceEn: String/);
  assert.match(store, /fun kindOf\(id: String\)/);
  assert.match(speaker, /val pick = store\.voiceFor\(hindi\)/); // the sentence's own language decides the voice
  assert.match(speaker, /put\("engine", pick\.substringBefore/); // the picked engine + voice go to /tts
  assert.match(speaker, /fun previewPick\(id: String, hindi: Boolean, voice: String\? = null, result: \(String\?\) -> Unit\)/);
  assert.match(speaker, /store\.cacheTag\(hasHindi\(text\)\)/); // a saved copy is per voice: changing the voice never replays the old one
  assert.match(speaker, /job\.own \|\| job\.dev/); // a chosen phone/own voice is still spoken under Voice lock
  assert.match(speaker, /if \(store\.phrasesAllowed\(\)\) VoicePhrases\.get/); // fixed server recordings are not played over a picked offline voice
  assert.match(main, /voiceLibrary\(true\)/); assert.match(main, /voiceLibrary\(false\)/);
  assert.match(main, /store\.needsRemote\(\)/);
  assert.match(main, /if \(why == null\) store\.setVoiceFor\(hindi, id\) else toast\(why\)/); // only a voice that really played is saved
  assert.match(main, /store\.voiceLock = !store\.voiceLock/); // Lock button inside the picker
});
