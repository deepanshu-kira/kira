// v4.7 server voice per AI: Friday keeps TTS_VOICE, Jarvis gets a male voice + "man" style line, Edith a different female voice. Fake Gemini; nothing real is called.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv } from './helpers.ts';
import { synthesize, voiceFor, PERSONA_VOICES } from '../src/app/tts.ts';

const ok = () => new Response(JSON.stringify({ steps: [{ content: [{ type: 'audio', mime_type: 'audio/l16;rate=24000', data: 'AAAA' }] }] }));
async function sent(persona: unknown, extra: Record<string, string> = {}, text = 'Namaste Boss, aaj ka din accha hai') {
  const { D1 } = makeDb(); const env = makeEnv(D1, { GEMINI_API_KEY: 'k', ...extra } as any);
  const real = globalThis.fetch; let body: any = null;
  try {
    globalThis.fetch = (async (_u: any, init: any) => { body = JSON.parse(init.body); return ok(); }) as any;
    assert.deepEqual(await synthesize(env, text, persona), { pcm: 'AAAA', rate: 24000 });
  } finally { globalThis.fetch = real; }
  const item = body.input[0].content[0];
  return { voice: body.generation_config.speech_config[0].voice as string, style: item.annotations[0].style as string, text: item.text as string };
}

test('voiceFor: each AI has its own voice, env overrides win, unknown or missing persona is Friday', () => {
  const { D1 } = makeDb(); const env = makeEnv(D1);
  assert.equal(voiceFor(env, 'friday'), 'Aoede'); assert.equal(voiceFor(env, undefined), 'Aoede'); assert.equal(voiceFor(env, 'hacker'), 'Aoede');
  assert.equal(voiceFor(env, 'jarvis'), PERSONA_VOICES.jarvis); assert.equal(voiceFor(env, 'edith'), PERSONA_VOICES.edith);
  assert.notEqual(PERSONA_VOICES.jarvis, PERSONA_VOICES.edith);
  const e2 = makeEnv(D1, { TTS_VOICE: 'Leda', TTS_VOICE_JARVIS: 'Puck', TTS_VOICE_EDITH: 'Zephyr' } as any);
  assert.deepEqual(['friday', 'jarvis', 'edith'].map((p) => voiceFor(e2, p)), ['Leda', 'Puck', 'Zephyr']);
});

test('synthesize: the request carries the persona voice and a matching delivery style; the style never enters the spoken text', async () => {
  const f = await sent('friday'); assert.equal(f.voice, 'Aoede'); assert.match(f.style, /warm/);
  const j = await sent('jarvis'); assert.equal(j.voice, PERSONA_VOICES.jarvis); assert.match(j.style, /calm/);
  const e = await sent('edith'); assert.equal(e.voice, PERSONA_VOICES.edith); assert.match(e.style, /crisp/);
  const hi = await sent('jarvis', {}, 'ठीक है बॉस, मैं देख रहा हूँ'); assert.equal(hi.text, 'ठीक है बॉस, मैं देख रहा हूँ');
  const none = await sent(undefined); assert.equal(none.voice, 'Aoede'); assert.equal(none.text, 'Namaste Boss, aaj ka din accha hai');
});
