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

import { secMsGecV2Sha, synthEdge, edgeBlocked, resetEdgeBlock, GEC_V2_PREFIX } from '../src/app/edge.ts';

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
