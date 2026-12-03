import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { isAllowedPath } from '../src/stockky/guard.ts';
import { signHmac, verifyHmac } from '../src/security/hmac.ts';
import { fmtAge, fmtQuotes, fmtKiraPortfolio, fmtPositions, fmtToday, fmtScalp, fmtGlobalCues, fmtAlerts, fmtPicks, fmtWatchlist, parseQuotes } from '../src/stockky/format.ts';

const P = '/api/kira';

test('guard allows only listed read paths', () => {
  for (const ok of ['/api/watchlist', '/api/stockky-hot/table?hours=24', '/api/data-feed/bulk-cache', '/realtrade/positions/DEMO', `${P}/portfolio`, `${P}/quote?symbol=TCS`])
    assert.equal(isAllowedPath(ok, P), true, ok);
  for (const bad of ['/realtrade/positions/REAL', '/realtrade/arm/x', '/realtrade/emergency-pause', '/api/trades/1', '/api/watchlist/../auth/login',
    '/auth/login', '/api/call/me', '/realtrade/close-all/1', '/realtrade/approvals/approve', '/api/notify', `${P}/portfolio/../arm`, '/api/watchlist?x=<script>'])
    assert.equal(isAllowedPath(bad, P), false, bad);
});

test('hmac matches node crypto, rejects tamper/old/replayed-format', async () => {
  const ts = String(Math.floor(Date.now() / 1000)), body = '{"type":"alert","symbol":"TCS","message":"नमस्ते"}';
  const expected = createHmac('sha256', 's3cret').update(`${ts}.${body}`).digest('hex');
  assert.equal(await signHmac('s3cret', ts, body), expected);
  assert.equal(await verifyHmac('s3cret', ts, body, expected), true);
  assert.equal(await verifyHmac('s3cret', ts, body + ' ', expected), false);
  assert.equal(await verifyHmac('other', ts, body, expected), false);
  assert.equal(await verifyHmac('s3cret', String(Number(ts) - 400), body, expected), false);
  assert.equal(await verifyHmac('s3cret', 'abc', body, expected), false);
});

test('formatters never invent numbers and show age', () => {
  assert.match(fmtAge(45), /45 second/); assert.match(fmtAge(600), /10 minute/);
  const q = fmtQuotes({ quotes: { TCS: { ltp: 4100.5, age_sec: 120 }, INFY: { ltp: 1500, age_sec: 30 } } }, ['TCS']);
  assert.match(q, /TCS: 4,100.5/); assert.match(q, /2 minute purana/); assert.doesNotMatch(q, /INFY/);
  assert.match(fmtQuotes({ weird: true }), /format pakka nahi/);
  assert.match(fmtWatchlist({ symbols: ['A', 'B'] }), /A, B/);
  assert.match(fmtPicks({ rows: [], count: 0 }), /koi hot pick nahi/);
  const old = new Date(Date.now() - 3_600_000).toISOString();
  assert.match(fmtKiraPortfolio({ as_of: old, positions: [{ symbol: 'TCS', qty: 1, avg_price: 1, ltp: 2, pnl: 1 }], total_pnl: 1 }), /10 minute se purana/);
});

test('parseQuotes: own change %, else derived from previous close, else null (never guessed)', () => {
  const rows = parseQuotes({ quotes: {
    A: { ltp: 97, change_pct: -2.5 },            // Stockky's own number wins
    B: { ltp: 97, prev_close: 100 },             // derived: -3
    C: { ltp: 97, prev_close: 0 },               // bad prev close -> unknown
    D: { ltp: 97 },                              // nothing to go on -> unknown
    E: { ltp: 97, change_pct: -2.5, prev_close: 50 },
  } });
  const by = Object.fromEntries(rows.map((r) => [r.symbol, r.chgPct]));
  assert.deepEqual(by, { A: -2.5, B: -3, C: null, D: null, E: -2.5 });
});

test('Stockky shapes: /kira/portfolio, DEMO positions list, and the /realtrade/kira prefix', () => {
  const real = fmtKiraPortfolio({ as_of: new Date().toISOString(), price_missing: 1, total_pnl: null,
    positions: [{ symbol: 'TCS', qty: 3, avg_price: 100, ltp: null, pnl: null }] });
  assert.match(real, /TCS \| qty 3 \| avg 100 \| ltp \? \| pnl \?/);
  assert.match(real, /Total PnL: \?/);
  assert.match(real, /live bhav nahi mila/);
  const demo = fmtPositions([{ symbol: 'INFY', qty_open: 4, avg_entry_price: 1500, current_price: 1510, unrealized_pnl: 40 }], 'DEMO');
  assert.match(demo, /qty 4 \| avg 1,500 \| ltp 1,510 \| pnl 40/);
  const R = '/realtrade/kira';
  assert.equal(isAllowedPath(`${R}/portfolio`, R), true);
  assert.equal(isAllowedPath(`${R}/close-all`, R), false);
  assert.equal(isAllowedPath('/realtrade/positions/REAL', R), false);
});

test('real Stockky shapes: global cues, price alerts, hot picks, quotes, today, position stocks', () => {
  assert.match(fmtGlobalCues({ fetched_at: 'x', rows: { '^GSPC': { price: 6000, previous_close: 5970, day_change_pct: 0.5, bar_date: '2026-12-02' } }, missing: [] }), /S&P 500: 6,000 \(0.5%\) \[2026-12-02\]/);
  assert.match(fmtAlerts({ alerts: [{ symbol: 'TCS', target_price: 4200, direction: 'above' }] }), /TCS above 4,200/);
  assert.match(fmtPicks({ rows: [{ symbol: 'INFY', summary: '', decision: 'BUY NOW' }] }), /INFY \| BUY NOW/);
  assert.equal(parseQuotes({ quotes: { TCS: { price: 100, day_change_pct: -1.5, previous_close: 50 } } })[0].chgPct, -1.5);
  assert.match(fmtToday({ closed: 1, winners: 0, losers: 1, gross_pnl: -20, net_pnl: null, trades: [{ symbol: 'A', gross_pnl: -20, net_pnl: null }] }), /Net: \?/);
  assert.match(fmtToday({ closed: 0, trades: [] }), /koi position band nahi/);
  assert.match(fmtScalp({ positions: [{ symbol: 'A', qty: 2, avg_price: 10, ltp: 11, pnl: 2 }], total_pnl: 2 }), /A \| qty 2/);
  for (const e of ['today', 'positionstocks', 'quotes?symbols=M%26M,TCS']) assert.equal(isAllowedPath(`/realtrade/kira/${e}`, '/realtrade/kira'), true, e);
});
