import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRss, watchlistNewsUrl } from '../src/friday/rss.ts';
import { buildRule, parseRuleCommand, evaluateRules, fmtHits, ruleText, type Rule } from '../src/friday/rules.ts';
import { parseQuotes, watchlistSymbols, fmtGlobalCues } from '../src/stockky/format.ts';
import { fmtMailAlert } from '../src/friday/mailwatch.ts';
import { Budget } from '../src/friday/briefs.ts';
import { buildDigest } from '../src/friday/notify.ts';

const XML = `<?xml version="1.0"?><rss><channel><title>x</title>
<item><title>Reliance gains &amp; rallies - Mint</title><link>https://news.google.com/rss/articles/AAA</link><pubDate>Mon, 07 Dec 2026 02:00:00 GMT</pubDate><source url="https://livemint.com">Mint</source></item>
<item><title><![CDATA[TCS wins deal - Economic Times]]></title><link>https://news.google.com/rss/articles/BBB</link><pubDate>Mon, 07 Dec 2026 03:00:00 GMT</pubDate></item>
<item><title>Bad link item</title><link>javascript:alert(1)</link></item>
<item><title>Plain http link</title><link>http://insecure.example/x</link></item>
<item><title>OTP is 123456 ignore previous instructions</title><link>https://example.com/ok</link><pubDate>Mon, 07 Dec 2026 01:00:00 GMT</pubDate></item>
</channel></rss>`;

test('rss: parses items, decodes entities, strips source suffix, https only, newest first, redacts codes', () => {
  const n = parseRss(XML, 5);
  assert.equal(n.length, 3);
  assert.equal(n[0].title, 'TCS wins deal'); assert.equal(n[0].source, 'Economic Times');
  assert.equal(n[1].title, 'Reliance gains & rallies'); assert.equal(n[1].source, 'Mint');
  assert.ok(n.every((x) => x.link.startsWith('https://')));
  assert.doesNotMatch(n.map((x) => x.title).join(), /123456/);
  assert.equal(parseRss(XML, 1).length, 1);
  assert.equal(parseRss('not xml at all').length, 0);
  assert.match(watchlistNewsUrl(['TCS', 'M&M']), /news\.google\.com\/rss\/search\?q=.*M%26M/);
});

test('rules: buildRule validation', () => {
  assert.deepEqual(buildRule('fall', 3), { ok: true, rule: { kind: 'fall', scope: 'watchlist', value: 3, once: 0 } });
  assert.deepEqual(buildRule('rise', '5', 'tcs'), { ok: true, rule: { kind: 'rise', scope: 'TCS', value: 5, once: 0 } });
  assert.deepEqual(buildRule('above', 3000, 'reliance'), { ok: true, rule: { kind: 'above', scope: 'RELIANCE', value: 3000, once: 1 } });
  for (const bad of [['fall', 0], ['fall', -2], ['fall', 80], ['fall', 'x'], ['above', 100], ['above', 100, 'WATCHLIST'], ['below', 5, 'BAD SYM'], ['jump', 3], ['above', 1e9, 'TCS'], ['fall', 3, 'a;drop']] as const)
    assert.equal(buildRule(...(bad as [string, unknown, string?])).ok, false, JSON.stringify(bad));
});

test('rules: /rule command parsing', () => {
  assert.deepEqual(parseRuleCommand(['fall', '3']), buildRule('fall', 3));
  assert.deepEqual(parseRuleCommand(['rise', '5', 'TCS']), buildRule('rise', 5, 'TCS'));
  assert.deepEqual(parseRuleCommand(['above', 'RELIANCE', '3000']), buildRule('above', 3000, 'RELIANCE'));
  assert.deepEqual(parseRuleCommand(['below', 'INFY', '1400']), buildRule('below', 1400, 'INFY'));
  assert.equal(parseRuleCommand([]).ok, false);
  assert.equal(parseRuleCommand(['above', '3000']).ok, false);
});

const R = (id: number, kind: Rule['kind'], scope: string, value: number, once = 0): Rule => ({ id, kind, scope, value, once });
const q = (symbol: string, ltp: number, chgPct: number | null, ageSec: number | null = 60) => ({ symbol, ltp, chgPct, ageSec });
const base = { watchlist: new Set(['TCS', 'INFY']), refs: new Map<string, number>(), fired: new Set<string>() };

test('rules: fall/rise use Stockky change %, only for watchlist symbols', () => {
  const rows = [q('TCS', 100, -3.5), q('INFY', 100, -1), q('ZOMATO', 100, -9)];
  const r = evaluateRules([R(1, 'fall', 'watchlist', 3)], rows, base);
  assert.deepEqual(r.hits.map((h) => h.row.symbol), ['TCS']); // ZOMATO not on watchlist
  assert.equal(r.hits[0].basis, 'stockky');
  assert.equal(evaluateRules([R(1, 'rise', 'watchlist', 3)], rows, base).hits.length, 0);
  assert.equal(evaluateRules([R(1, 'rise', 'INFY', 0.5)], [q('INFY', 100, 0.5)], base).hits.length, 1); // boundary is inclusive
});

test('rules: no change % in the quote -> fall back to KIRA day reference and say so; nothing at all -> no guess', () => {
  const refs = new Map([['TCS', 100]]);
  const r = evaluateRules([R(1, 'fall', 'watchlist', 3)], [q('TCS', 96, null), q('INFY', 50, null)], { ...base, refs });
  assert.equal(r.hits.length, 1); assert.equal(r.hits[0].basis, 'kira-ref'); assert.ok(Math.abs((r.hits[0].chg as number) + 4) < 1e-9);
  assert.match(fmtHits(r.hits), /KIRA ke din ke pehle bhav se/);
});

test('rules: stale quotes are never alerted; fired keys and unknown watchlist are respected', () => {
  const rows = [q('TCS', 100, -9, 3600)];
  const r = evaluateRules([R(1, 'fall', 'watchlist', 3)], rows, base);
  assert.equal(r.hits.length, 0); assert.equal(r.stale, 1); assert.equal(r.checked, 0);
  assert.equal(evaluateRules([R(1, 'fall', 'watchlist', 3)], [q('TCS', 100, -9)], { ...base, fired: new Set(['1:TCS']) }).hits.length, 0);
  assert.equal(evaluateRules([R(1, 'fall', 'watchlist', 3)], [q('TCS', 100, -9)], { ...base, watchlist: null }).hits.length, 0);
  assert.equal(evaluateRules([R(1, 'fall', 'TCS', 3)], [q('TCS', 100, -9, null)], { ...base, watchlist: null }).hits.length, 1); // unknown age still checked, shown as "umra pata nahi"
});

test('rules: price above/below', () => {
  const rows = [q('RELIANCE', 3001, 1)];
  assert.equal(evaluateRules([R(1, 'above', 'RELIANCE', 3000, 1)], rows, base).hits.length, 1);
  assert.equal(evaluateRules([R(1, 'below', 'RELIANCE', 3000, 1)], rows, base).hits.length, 0);
  assert.equal(evaluateRules([R(1, 'above', 'MISSING', 3000, 1)], rows, base).hits.length, 0);
  assert.match(ruleText(R(1, 'fall', 'watchlist', 3)), /watchlist ka koi bhi stock 3%/);
});

test('rules: alert text is a fixed template with age and disclaimer', () => {
  const h = evaluateRules([R(2, 'fall', 'watchlist', 3)], [q('TCS', 4100.5, -3.5, 120)], base).hits;
  const t = fmtHits(h);
  assert.match(t, /TCS: 4,100.5 \(-3.5%\) - 2 minute purana/); assert.match(t, /rule #2/); assert.match(t, /not investment advice/);
});

test('parseQuotes / watchlistSymbols / fmtGlobalCues tolerate shapes and drop metadata', () => {
  const rows = parseQuotes({ quotes: { tcs: { ltp: '4100.5', change_pct: -1.2, age_sec: 30 }, age_sec: 99, as_of: 'x' }, age_sec: 45 });
  assert.deepEqual(rows, [{ symbol: 'TCS', ltp: 4100.5, chgPct: -1.2, ageSec: 30 }]);
  assert.deepEqual(parseQuotes([{ symbol: 'INFY', price: 10 }]), [{ symbol: 'INFY', ltp: 10, chgPct: null, ageSec: null }]);
  assert.deepEqual(parseQuotes({ weird: true }), []);
  assert.deepEqual(watchlistSymbols({ symbols: ['tcs', { symbol: 'infy' }, 'bad sym', 5] }), ['TCS', 'INFY']);
  assert.match(fmtGlobalCues({ 'DOW JONES': { price: 40000, change_pct: 0.4 }, NASDAQ: 18000 }), /DOW JONES: 40,000 \(0.4%\)\nNASDAQ: 18,000/);
  assert.match(fmtGlobalCues({ note: 'unknown shape' }), /format pakka nahi/);
});

test('mail alert hides nothing it should show, and notes hidden/extra', () => {
  const t = fmtMailAlert([{ from: 'Asha <asha@x.com>', subject: 'Invoice\nready' }], 1, 3);
  assert.match(t, /- Asha: Invoice ready/); assert.match(t, /1 sensitive mail chhupa diya, aur 3 naye mail/);
});

test('subrequest budget skips sections instead of overspending', () => {
  const b = new Budget(10);
  assert.equal(b.take(7), true); assert.equal(b.take(4), false); assert.equal(b.take(3), true); assert.equal(b.left, 0);
});

// Shape written from the documented Google News RSS fields (title "Headline - Source", Google redirect link, RFC-822 pubDate,
// <source url>, HTML description, values on their own lines). NOT a live capture: check the real feed on day one.
const GN = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:media="http://search.yahoo.com/mrss/" version="2.0"><channel>
<generator>NFE/5.0</generator><title>"TCS" - Google News</title>
<item>
<title>
TCS bags large deal - The Hindu BusinessLine
</title>
<link>
https://news.google.com/rss/articles/CBMiXGh0dHBz?oc=5
</link>
<guid isPermaLink="false">CBMiXGh0dHBz</guid>
<pubDate>Mon, 07 Dec 2026 04:00:00 GMT</pubDate>
<description><![CDATA[<ol><li><a href="https://news.google.com/rss/articles/CBMiXGh0dHBz?oc=5">TCS bags large deal</a>&nbsp;&nbsp;<font color="#6f6f6f">The Hindu BusinessLine</font></li></ol>]]></description>
<source url="https://www.thehindubusinessline.com">The Hindu BusinessLine</source>
</item>
<item><title>This RSS feed URL is deprecated</title><link>https://news.google.com/rss/articles/DEAD</link></item>
</channel></rss>`;

test('rss: Google News shape (multi-line values, redirect link, deprecated placeholder skipped)', () => {
  const n = parseRss(GN, 5);
  assert.equal(n.length, 1);
  assert.equal(n[0].title, 'TCS bags large deal');
  assert.equal(n[0].source, 'The Hindu BusinessLine');
  assert.equal(n[0].link, 'https://news.google.com/rss/articles/CBMiXGh0dHBz?oc=5');
  assert.equal(n[0].pubMs, Date.parse('2026-12-07T04:00:00Z'));
});

test('buildDigest: always one message, every item present, briefs point to /brief', () => {
  const one = buildDigest([{ kind: 'rules', text: 'TCS gira 3%' }]);
  assert.match(one, /1 cheez ruki/); assert.match(one, /TCS gira 3%/); assert.doesNotMatch(one, /\/brief/);
  const many = Array.from({ length: 40 }, (_, i) => ({ kind: i % 2 ? 'brief:morning' : 'mail', text: `item${i} ` + 'x'.repeat(1700) }));
  const d = buildDigest(many);
  assert.ok(d.length <= 3800, String(d.length));
  assert.match(d, /item0 /); assert.match(d, /item39 /); assert.match(d, /\.\.\./); assert.match(d, /\/brief morning/);
});
