// v5.14.4: web search no longer dies on one slow/blocked engine (DuckDuckGo timeout, Google News 503).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBingRss, searchWeb } from '../src/ai/websearch.ts';
import { fetchNews } from '../src/friday/rss.ts';

const BING = `<rss version="2.0"><channel><item><title>NSE holidays 2027</title><link>https://www.nseindia.com/resources/exchange-communication-holidays</link><description>Trading holidays &amp; settlement</description></item><item><title>bad link</title><link>http://insecure.example/x</link></item></channel></rss>`;
const NEWS = `<rss><channel><item><title>Sensex up - Mint</title><link>https://example.com/a</link><pubDate>Mon, 07 Dec 2026 04:00:00 GMT</pubDate></item></channel></rss>`;

test('parseBingRss: real https links only, text cleaned', () => {
  const r = parseBingRss(BING);
  assert.equal(r.length, 1); assert.equal(r[0].url, 'https://www.nseindia.com/resources/exchange-communication-holidays');
  assert.equal(r[0].snippet, 'Trading holidays & settlement');
});

test('fetchNews: a 503 is retried once, then works', async () => {
  const real = globalThis.fetch; let n = 0;
  globalThis.fetch = (async () => (++n === 1 ? new Response('x', { status: 503 }) : new Response(NEWS))) as typeof fetch;
  try { const r = await fetchNews('https://news.example/rss', 3); assert.equal(n, 2); assert.equal(r.length, 1); } finally { globalThis.fetch = real; }
});

test('fetchNews: a 404 is not retried', async () => {
  const real = globalThis.fetch; let n = 0;
  globalThis.fetch = (async () => { n++; return new Response('x', { status: 404 }); }) as typeof fetch;
  try { await assert.rejects(fetchNews('https://news.example/rss', 3), /rss 404/); assert.equal(n, 1); } finally { globalThis.fetch = real; }
});

test('searchWeb: DuckDuckGo times out, Bing answers -> hits via bing (no key needed)', async () => {
  const real = globalThis.fetch; const err = console.error; console.error = () => {};
  globalThis.fetch = (async (u: any) => {
    const url = String(u);
    if (url.includes('duckduckgo')) throw new DOMException('timeout', 'TimeoutError');
    if (url.includes('bing.com/search')) return new Response(BING);
    return new Response('x', { status: 503 });
  }) as typeof fetch;
  try { const r = await searchWeb({} as any, 'nse holidays', 5); assert.equal(r.via, 'bing'); assert.equal(r.hits.length, 1); }
  finally { globalThis.fetch = real; console.error = err; }
});

test('searchWeb: ddg + bing down, Wikipedia answers', async () => {
  const real = globalThis.fetch; const err = console.error; console.error = () => {};
  globalThis.fetch = (async (u: any) => {
    const url = String(u);
    if (url.includes('wikipedia.org')) return new Response(JSON.stringify({ query: { search: [{ title: 'Nifty 50', snippet: 'index of <span>NSE</span>' }] } }));
    return new Response('x', { status: 503 });
  }) as typeof fetch;
  try { const r = await searchWeb({} as any, 'nifty 50', 5); assert.equal(r.via, 'wikipedia'); assert.equal(r.hits[0].url, 'https://en.wikipedia.org/wiki/Nifty_50'); }
  finally { globalThis.fetch = real; console.error = err; }
});

import { secMsGec, secMsGecV2Sha, synthEdge, edgeBlocked, resetEdgeBlock, GEC_V2_PREFIX } from '../src/app/edge.ts';

test('v2 token SHA half: 57-byte prefix + ticks + token matches the published reference vectors', async () => {
  assert.equal(new TextEncoder().encode(GEC_V2_PREFIX).length, 57);
  assert.equal(await secMsGecV2Sha(1791888000 * 1000), '56E821F95D4579C5B7C7E33DC7303FF379EC36D510213555BBBB9EB17EF15876'); // rany2/edge-tts#492
  assert.equal(await secMsGecV2Sha(1729900000 * 1000), '103B2FE3AC01F6E41589E122B054FEAA29908FF87A67426A52501CBAD60BCE89'); // tyrad/read-aloud#1
});

test('Edge 403 from both hosts: next calls fail fast (no new request) until the block is reset', async () => {
  resetEdgeBlock();
  const real = globalThis.fetch; const err = console.error; console.error = () => {}; let n = 0;
  globalThis.fetch = (async () => { n++; return new Response('no', { status: 403 }); }) as typeof fetch;
  try {
    assert.equal(await synthEdge({} as any, 'namaste', 'hi-IN-SwaraNeural'), null);
    assert.ok(edgeBlocked()); const first = n; assert.ok(first >= 2);
    assert.equal(await synthEdge({} as any, 'namaste', 'hi-IN-SwaraNeural'), null);
    assert.equal(n, first); // no further request while blocked
  } finally { globalThis.fetch = real; console.error = err; resetEdgeBlock(); }
});

// Golden vectors: produced by running rany2/edge-tts 7.3.1 drm.py generate_sec_ms_gec_v2(unix_seconds). The first two are the ones published in edge-tts#492 and read-aloud#1.
const GOLDEN: Record<string, string> = {
  "1791888000": "492D7694A183A45E-56E821F95D4579C5B7C7E33DC7303FF379EC36D510213555BBBB9EB17EF15876",
  "1729900000": "8350A5B1232C2B03-103B2FE3AC01F6E41589E122B054FEAA29908FF87A67426A52501CBAD60BCE89",
  "1700000000": "2CD23A2CA0B2595A-F3C846C370E05F9CC83ACC5F995C5F5D87A4D0F14CE8936A0F902E64099E38A2",
  "2000000000": "2D62557F1142BC5D-FD9C30C68FF194A5EE6B45FEFC5E2BA1D1239F88A90569AB55CFFFAA7799F40E",
  "1785931200": "891F4E4DDDDE86DA-396C2CA49A1E3841030B49ACAFE1DA862A7F1A13504334AE8BC41CAEB5D249EF",
  "1796560000": "C1D5627CE3269CBA-A4DAFF81B352DB70D0E9AB44790983C0F57576E2FC127F8EE041DCC59B28DBE2",
  "1796560299": "76B7D481CA5DB613-7D06C921251931A5F7D1127DBB3985ABA155D3819117D75F9CDC3428BF3EFF2C",
  "1796560300": "76B7D481CA5DB613-7D06C921251931A5F7D1127DBB3985ABA155D3819117D75F9CDC3428BF3EFF2C"
};
test('Sec-MS-GEC v2 (CS64 + SHA-256) equals the Python reference byte for byte', async () => {
  for (const [t, tok] of Object.entries(GOLDEN)) assert.equal(await secMsGec(Number(t) * 1000), tok, t);
});

// v5.14.6: an event the AI wrote with LAST year's date ("Sunday, 07 Dec 2025" when it is Dec 2026) must not be created in the past.
import { fixStaleYear } from '../src/lib/time.ts';
import { calTimes } from '../src/tools/write.ts';
test('fixStaleYear: last year moves to the coming date; this year / past this year / junk are left alone', () => {
  const now = new Date('2026-12-06T08:00:00Z'); // Sun 6 Dec 2026, IST afternoon
  assert.equal(fixStaleYear('2025-12-07T08:00:00+05:30', now), '2026-12-07T08:00:00+05:30');
  assert.equal(fixStaleYear('2025-03-01T08:00:00+05:30', now), '2027-03-01T08:00:00+05:30'); // already gone this year: next year
  assert.equal(fixStaleYear('2026-12-07T08:00:00+05:30', now), null);
  assert.equal(fixStaleYear('kal subah', now), null);
});
test('calTimes: stale start moves, end keeps its distance; a good time is untouched', () => {
  const y = new Date().getFullYear();
  const r = calTimes({ start: `${y - 1}-12-31T20:00:00+05:30`, end: `${y - 1}-12-31T21:00:00+05:30` });
  assert.equal(r.moved, true); assert.equal(r.e - r.s, 3_600_000);
  const f = calTimes({ start: `${y + 1}-01-05T10:00:00+05:30` });
  assert.equal(f.moved, false); assert.equal(f.e - f.s, 3_600_000);
});
