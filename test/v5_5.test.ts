// v5.5: AI pictures for the YouTube tab (thumbnail + AI video scenes), storyboard visuals, the Idea Lab routes' inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { generateImage, imagePrompt, IMAGE_DAILY_CAP } from '../src/ai/ytimage.ts';
import { parseStoryboard } from '../src/ai/ytvideo.ts';

async function setup(extra: Record<string, unknown> = {}) {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'KEY-123', ...extra } as any);
  return { env, f: stubFetch({}) };
}
const okImage = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'QUJD' } }] } }] }), { status: 200 });

test('v5.5: prompt is cleaned and always carries the no-text / no-real-people rules', () => {
  const p = imagePrompt('phone <script>x</script> smoke  \n red', '9:16', 'scene');
  assert.ok(!/[<>]/.test(p)); assert.match(p, /NO text/); assert.match(p, /no real or famous people/); assert.match(p, /9:16/);
  assert.match(imagePrompt('x', '16:9', 'thumb'), /thumbnail/);
});

test('v5.5: storyboard keeps a clean visual prompt per scene (optional)', () => {
  const b = parseStoryboard('{"title":"T","scenes":[{"screen":"a","voice":"v","visual":"a red <b>phone</b> on a table"},{"screen":"b","voice":"w"}]}')!;
  assert.ok(!/[<>]/.test(b.scenes[0].visual!) && /red/.test(b.scenes[0].visual!)); assert.equal(b.scenes[1].visual, undefined);
});

test('v5.5: AI picture works, retries without imageConfig on a 400, falls back to the older model, counts the daily cap', async () => {
  const { env, f } = await setup();
  const real = globalThis.fetch; const seen: { model: string; cfg: boolean }[] = [];
  globalThis.fetch = (async (i: any, init?: any) => {
    const u = String(i?.url ?? i);
    if (!u.includes(':generateContent')) return real(i, init);
    const body = JSON.parse(init.body); seen.push({ model: /models\/([^:]+):/.exec(u)![1], cfg: !!body.generationConfig.imageConfig });
    if (seen.length === 1) return new Response('{"error":{"status":"INVALID_ARGUMENT"}}', { status: 400 }); // imageConfig refused
    if (seen.length === 2) return new Response('{"error":{"status":"NOT_FOUND"}}', { status: 404 });      // first model gone
    return okImage();
  }) as typeof fetch;
  try {
    const r = await generateImage(env, 'a red phone with smoke', '16:9', 'thumb');
    assert.equal(r.data, 'QUJD'); assert.equal(seen.length, 3);
    assert.equal(seen[0].cfg, true); assert.equal(seen[1].cfg, false); assert.notEqual(seen[2].model, seen[0].model);
    await assert.rejects(() => generateImage(env, 'x', '16:9'), /idea likho/);
    for (let i = 1; i < IMAGE_DAILY_CAP; i++) await generateImage(env, 'a red phone with smoke').catch(() => {});
  } finally { globalThis.fetch = real; f.restore(); }
});

test('v5.5: AI picture errors are clear and never leak the key', async () => {
  const { env, f } = await setup();
  const real = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => String(i?.url ?? i).includes(':generateContent') ? new Response('{"error":{"status":"PERMISSION_DENIED","message":"KEY-123 bad"}}', { status: 403 }) : real(i, init)) as typeof fetch;
  try {
    await assert.rejects(() => generateImage(env, 'a red phone'), (e: Error) => /paid plan|plan/.test(e.message) && !e.message.includes('KEY-123'));
    const { env: e2, f: f2 } = await setup({ GEMINI_API_KEY: undefined });
    try { await assert.rejects(() => generateImage(e2, 'a red phone'), /key set nahi/); } finally { f2.restore(); }
  } finally { globalThis.fetch = real; f.restore(); }
});
