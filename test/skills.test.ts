// Skills pack + Hindi/voice fixes. Pure maths is checked exactly; web skills run against a scripted fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { executeTool } from '../src/tools/exec.ts';
import { skillTools } from '../src/skills/index.ts';
import { hindiWords } from '../src/skills/hindi.ts';
import { marketState } from '../src/skills/market.ts';
import { sunTimes } from '../src/skills/health.ts';
import { routeAgent, agentTools } from '../src/brain/router.ts';
import { parseModelJson } from '../src/brain/parse.ts';
import { cleanForSpeech, synthesize } from '../src/app/tts.ts';
import { addFact, searchFacts } from '../src/memory/memory.ts';

const env0 = () => { const { D1 } = makeDb(); return makeEnv(D1, { GEMINI_API_KEY: 'k' } as any); };
const run = async (name: string, args: Record<string, unknown> = {}, locked = false) => (await executeTool(env0(), name, args, 'ai', { locked })).text;

test('skills: all names valid, many registered, work on a locked phone', async () => {
  assert.ok(skillTools.length >= 50);
  assert.match(await run('skill_calculator', { expression: '(1250*18)/100' }, true), /= 225/);
});

test('skills: finance maths is exact', async () => {
  assert.match(await run('skill_emi', { principal: 1000000, annual_rate: 9, years: 10 }), /12,667\.58/);
  assert.match(await run('skill_gst', { amount: 1000, rate: 18 }), /1,180/);
  assert.match(await run('skill_cagr', { start: 100, end: 200, years: 5 }), /14\.87%/);
  assert.match(await run('skill_position_size', { capital: 100000, risk_pct: 1, entry: 100, stop: 95 }), /quantity 200/);
});

test('skills: Hindi number words and date', async () => {
  assert.equal(hindiWords(123456), 'एक लाख तेईस हज़ार चार सौ छप्पन');
  assert.equal(hindiWords(99), 'निन्यानवे');
  assert.equal(hindiWords(100), 'एक सौ');
  assert.match(await run('skill_hindi_date', { date: '2026-12-03' }), /गुरुवार, 3 दिसंबर 2026/);
});

test('skills: text kit, sun, zodiac, market rules', async () => {
  assert.match(await run('skill_encode', { op: 'sha256', text: 'abc' }), /^ba7816bf/);
  assert.equal(await run('skill_encode', { op: 'base64_decode', text: '4KS54KS/4KSC4KSm4KWA' }), 'हिंदी');
  assert.match(await run('skill_base_convert', { value: 'ff', from_base: 16, to_base: 2 }), /11111111/);
  assert.match(await run('skill_zodiac', { date: '2000-05-09' }), /Taurus/);
  const s = sunTimes(26.85, 80.95, Date.UTC(2026, 11, 3))!;
  assert.ok(s.rise > 6 * 60 + 30 && s.rise < 6 * 60 + 50 && s.set > 17 * 60 && s.set < 17 * 60 + 25);
  const sat = new Date('2026-12-05T05:00:00Z'), tue = new Date('2026-12-08T05:00:00Z'); // Sat / Tue 10:30 IST
  assert.equal(marketState(sat, new Set()).open, false);
  assert.equal(marketState(tue, new Set()).open, true);
  assert.equal(marketState(tue, new Set(['2026-12-08'])).open, false);
});

test('skills: capabilities lists the real tools (calendar included)', async () => {
  const t = await run('skill_capabilities');
  assert.match(t, /Calendar/); assert.match(t, /skill_?|weather/); assert.match(t, /NAHI kar sakti/);
});

test('skills: web skills use fixed hosts and fail politely', async () => {
  const f = stubFetch({
    'geocoding-api.open-meteo.com': { results: [{ name: 'Lucknow', admin1: 'Uttar Pradesh', latitude: 26.8, longitude: 80.9 }] },
    'api.open-meteo.com': { current: { temperature_2m: 24, apparent_temperature: 25, relative_humidity_2m: 40, wind_speed_10m: 5, weather_code: 0 }, daily: { temperature_2m_min: [10, 11, 12], temperature_2m_max: [24, 25, 26], precipitation_probability_max: [0, 5, 10] } },
    'api.frankfurter.dev': { date: '2026-12-02', rates: { INR: 90 } },
  });
  try {
    assert.match(await run('skill_weather', { place: 'Lucknow' }), /Lucknow, Uttar Pradesh: abhi 24°C.*saaf aasmaan/);
    assert.match(await run('skill_currency', { amount: 10, from: 'usd', to: 'inr' }), /Rs 900/);
  } finally { f.restore(); }
  const g = stubFetch({});
  try { assert.match(await run('skill_wiki', { topic: 'India' }), /nahi mili/); } finally { g.restore(); }
});

test('hindi: Devanagari keywords route to the right specialist', () => {
  assert.equal(routeAgent('मेरा कैलेंडर दिखाओ'), 'mail');
  assert.equal(routeAgent('सुबह 6 बजे का अलार्म लगाओ'), 'phone');
  assert.equal(routeAgent('आज की खबर बताओ'), 'scout');
  assert.equal(routeAgent('निफ्टी का भाव क्या है'), 'stock');
  assert.ok(agentTools('mail').has('skill_capabilities') && agentTools('stock').has('skill_crypto'));
});

test('hindi: memory search finds Devanagari words (matras no longer split tokens)', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, {} as any);
  const f = stubFetch({});
  try {
    const added = await addFact(env, 'मेरा जन्मदिन 9 मई को है', 'note', 'user');
    assert.equal(added.status, 'added');
    const r = await searchFacts(env, 'जन्मदिन कब है', 3);
    assert.ok(r.some((x) => x.text.includes('जन्मदिन')));
  } finally { f.restore(); }
});

test('voice: spoken text is parsed and cleaned for the TTS voice', () => {
  const o = parseModelJson('{"say":"Done","spoken":"हो गया","tool":null,"remember":[]}');
  assert.equal(o.spoken, 'हो गया');
  assert.equal(parseModelJson('plain').spoken, '');
  assert.equal(cleanForSpeech('**Boss** https://x.com/a skill_coin_flip 😀 24°C'), 'Boss link skill coin flip 24 degree celsius');
});

test('voice: 3.8 TTS via Interactions (style in metadata); a retired MODEL_TTS is ignored; 429 -> Lite; 400 -> generateContent; all fail -> null', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, { GEMINI_API_KEY: 'k', MODEL_TTS: 'gemini-3.1-flash-tts-preview' } as any);
  const real = globalThis.fetch; const calls: { url: string; body: any }[] = [];
  try {
    globalThis.fetch = (async (u: any, init: any) => {
      calls.push({ url: String(u), body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'audio', mime_type: 'audio/l16;rate=24000', data: 'AAAA' }] }] }));
    }) as any;
    assert.deepEqual(await synthesize(env, 'Namaste Boss'), { pcm: 'AAAA', rate: 24000 });
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /v1beta\/interactions$/);
    assert.equal(calls[0].body.model, 'gemini-3.8-flash-tts');
    assert.equal(calls[0].body.input[0].content[0].text, 'Namaste Boss');

    calls.length = 0;
    globalThis.fetch = (async (u: any, init: any) => {
      const b = JSON.parse(init.body); calls.push({ url: String(u), body: b });
      if (b.model === 'gemini-3.8-flash-tts') return new Response('{}', { status: 429 });
      return new Response(JSON.stringify({ steps: [{ content: [{ type: 'audio', data: 'BBBB' }] }] }));
    }) as any;
    assert.deepEqual(await synthesize(env, 'Namaste Boss'), { pcm: 'BBBB', rate: 24000 });
    assert.deepEqual(calls.map((c) => c.body.model), ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']);

    calls.length = 0;
    globalThis.fetch = (async (u: any, init: any) => {
      calls.push({ url: String(u), body: JSON.parse(init.body) });
      if (String(u).endsWith('/interactions')) return new Response('{}', { status: 400 });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: 'CCCC' } }] } }] }));
    }) as any;
    assert.deepEqual(await synthesize(env, 'Namaste Boss'), { pcm: 'CCCC', rate: 24000 });
    assert.match(calls[1].url, /gemini-3\.8-flash-tts:generateContent$/);

    globalThis.fetch = (async () => new Response('{}', { status: 500 })) as any;
    assert.equal(await synthesize(env, 'Namaste Boss'), null);
  } finally { globalThis.fetch = real; }
});
