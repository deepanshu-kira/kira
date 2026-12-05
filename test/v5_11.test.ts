// v5.11 YouTube: Pacific-day quota, separate search/upload buckets, AI-content (synthetic media) disclosure, 10 MB thumbnails, engaged views.
// Google is stubbed: nothing here talks to a real channel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { encrypt } from '../src/security/crypto.ts';
import { setSetting, getUsageOn } from '../src/db.ts';
import { ptDateKey, nextPtMidnightMs } from '../src/lib/time.ts';
import { ytAddSearch, ytAddUpload, ytQuotaStatus, ytSearchError, ytUploadError, ytUnitsUsed } from '../src/google/ytquota.ts';
import { subsText } from '../src/google/youtube.ts';
import { THUMB_MAX_BYTES, setVideoStatus, setSyntheticMedia, searchRivals } from '../src/google/ytx.ts';
import { synthOf } from '../src/tools/write.ts';
import { getTool } from '../src/tools/registry.ts';
import { AUTO_OK } from '../src/app/autopilot.ts';
import { YT_ACT_TOOLS } from '../src/app/ytroutes.ts';
import { executeTool } from '../src/tools/exec.ts';

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const env = (extra: Record<string, unknown> = {}) => { const { D1 } = makeDb(); return makeEnv(D1, extra as any); };
async function google(e: ReturnType<typeof makeEnv>) {
  Object.assign(e, { TOKEN_ENC_KEY: KEY, GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs' });
  await setSetting(e, 'g_access', await encrypt(KEY, 'AT'));
  await setSetting(e, 'g_access_exp', String(Date.now() + 3_600_000));
  await setSetting(e, 'g_refresh', await encrypt(KEY, 'RT'));
  await setSetting(e, 'g_write', '1');
}

test('v5.11: the YouTube day is the Pacific date and resets at Pacific midnight (DST-safe)', () => {
  // 2026-12-05 10:00 IST = 2026-12-04 20:30 PST
  assert.equal(ptDateKey(Date.parse('2026-12-05T10:00:00+05:30')), '2026-12-04');
  // 14:00 IST is after PST midnight (13:30 IST in winter)
  assert.equal(ptDateKey(Date.parse('2026-12-05T14:00:00+05:30')), '2026-12-05');
  const now = Date.parse('2026-12-05T10:00:00+05:30');
  assert.equal(new Date(nextPtMidnightMs(now)).toISOString().slice(0, 16), '2026-12-05T08:00'); // 00:00 PST = 08:00 UTC
  const summer = Date.parse('2026-07-01T10:00:00+05:30');
  assert.equal(new Date(nextPtMidnightMs(summer)).toISOString().slice(0, 16), '2026-07-01T07:00'); // 00:00 PDT = 07:00 UTC
});

test('v5.11: search and upload have their own 100-a-day buckets; legacy mode charges 100 shared units', async () => {
  const e = env();
  assert.equal(await ytSearchError(e), '');
  for (let i = 0; i < 95; i++) await ytAddSearch(e);
  assert.match(await ytSearchError(e), /search limit lagbhag khatam hai \(95\/100/);
  assert.match(await ytSearchError(e), /IST par reset/);
  assert.equal(await ytUnitsUsed(e), 0, 'a search no longer eats the shared units');
  await ytAddUpload(e);
  assert.equal(await getUsageOn(e, 'ytq_upload', ptDateKey()), 1);
  assert.equal(await ytUploadError(e), '');
  const q = await ytQuotaStatus(e);
  assert.equal(q.mode, 'granular'); assert.equal(q.search, 95); assert.equal(q.upload, 1); assert.equal(q.units_cap, 10_000);

  const big = env({ YT_SEARCH_DAILY: '1000', YT_UPLOAD_DAILY: 'junk' });
  for (let i = 0; i < 95; i++) await ytAddSearch(big);
  assert.equal(await ytSearchError(big), '', 'a raised limit is respected');
  assert.equal((await ytQuotaStatus(big)).upload_cap, 100, 'junk falls back to 100');

  const old = env({ YT_QUOTA_MODE: 'legacy' });
  await ytAddSearch(old); await ytAddUpload(old);
  assert.equal(await ytUnitsUsed(old), 200);
  assert.equal((await ytQuotaStatus(old)).mode, 'legacy');
});

test('v5.11: rivals search refuses before calling Google when today\'s searches are used up', async () => {
  const e = env(); await google(e);
  for (let i = 0; i < 99; i++) await ytAddSearch(e);
  const f = stubFetch({});
  try {
    await assert.rejects(searchRivals(e, 'cooking'), /search limit/);
    assert.ok(!f.calls.some((u) => u.includes('/search?')), 'no search call went out');
  } finally { f.restore(); }
});

test('v5.11: subscriber counts are shown as approximate (the API rounds them)', () => {
  assert.equal(subsText('950'), '950');
  assert.equal(subsText('12300'), '~12,300');
  assert.equal(subsText('5', true), 'hidden');
  assert.equal(subsText(undefined), '?');
});

test('v5.11: synthOf only decides when Boss said so', () => {
  for (const v of ['yes', 'Haan', 'true']) assert.equal(synthOf({ synthetic: v }), true);
  for (const v of ['no', 'nahi', 'false']) assert.equal(synthOf({ synthetic: v }), false);
  for (const v of [undefined, '', 'maybe']) assert.equal(synthOf({ synthetic: v }), undefined);
});

test('v5.11: privacy change keeps the AI-content disclosure; youtube_set_synthetic keeps privacy and schedule', async () => {
  const e = env(); await google(e);
  const puts: any[] = [];
  const f = stubFetch({
    '/youtube/v3/videos?part=status&id=': { items: [{ status: { privacyStatus: 'private', publishAt: '2026-12-10T10:00:00Z', containsSyntheticMedia: true, embeddable: true } }] },
  });
  const real = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => {
    const u = String(i);
    if (init?.method === 'PUT' && u.includes('/videos?part=status')) { puts.push(JSON.parse(init.body)); return new Response('{}', { headers: { 'content-type': 'application/json' } }); }
    return real(i, init);
  }) as typeof fetch;
  try {
    await setVideoStatus(e, 'dQw4w9WgXcQ', 'unlisted');
    assert.equal(puts[0].status.containsSyntheticMedia, true);
    assert.equal(puts[0].status.privacyStatus, 'unlisted');
    await setSyntheticMedia(e, 'dQw4w9WgXcQ', false);
    assert.equal(puts[1].status.containsSyntheticMedia, false);
    assert.equal(puts[1].status.privacyStatus, 'private');
    assert.equal(puts[1].status.publishAt, '2026-12-10T10:00:00Z');
  } finally { globalThis.fetch = real; f.restore(); }
});

test('v5.11: youtube_set_synthetic is an approval-only L2 tool reachable from the dashboard', async () => {
  const t = getTool('youtube_set_synthetic');
  assert.ok(t); assert.equal(t!.level, 'L2');
  assert.ok(!AUTO_OK.has('youtube_set_synthetic'), 'never runs without Approve');
  assert.ok(YT_ACT_TOOLS.has('youtube_set_synthetic'));
  const e = env(); await google(e);
  const r = await executeTool(e, 'youtube_set_synthetic', { video_id: 'dQw4w9WgXcQ', synthetic: 'haan' }, 'ai');
  assert.ok(r.pending, r.text); assert.match(r.pending!.preview, /LAGANA/);
  const bad = await executeTool(e, 'youtube_set_synthetic', { video_id: 'dQw4w9WgXcQ', synthetic: 'shayad' }, 'ai');
  assert.equal(bad.ok, false);
});

test('v5.11: thumbnails up to 10 MB, dashboard shows the new quota box and AI label', () => {
  assert.equal(THUMB_MAX_BYTES, 10_000_000);
  const js = readFileSync(new URL('../public/dashboard/youtube.js', import.meta.url), 'utf8');
  assert.ok(!/2 MB|2000000/.test(js));
  assert.match(js, /function ytQuotaBox/);
  assert.match(js, /youtube_set_synthetic/);
  assert.match(js, /synthetic: synth\.value === 'yes'/);
  assert.ok(!/innerHTML/.test(js), 'server text only via textContent');
});
