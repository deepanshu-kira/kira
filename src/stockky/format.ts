// Fixed templates. Numbers come straight from the API; nothing here is estimated or sent to an AI.
import { formatISTShort } from '../lib/time.ts';

const num = (v: unknown): string => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : v == null ? '?' : String(v));
const pick = (o: any, ...keys: string[]) => { for (const k of keys) if (o?.[k] !== undefined && o?.[k] !== null) return o[k]; return undefined; };
const clean = (s: unknown, max = 120) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max);
const arr = (d: any, ...keys: string[]): any[] => (Array.isArray(d) ? d : (keys.map((k) => d?.[k]).find(Array.isArray) ?? []));

export function fmtAge(sec: unknown): string {
  const s = Number(sec);
  if (!Number.isFinite(s) || s < 0) return 'umra pata nahi';
  if (s < 90) return `${Math.round(s)} second purana`;
  if (s < 5400) return `${Math.round(s / 60)} minute purana`;
  return `${(s / 3600).toFixed(1)} ghante purana`;
}

const unknownShape = (d: unknown) => `(format pakka nahi, kaccha jawab)\n${JSON.stringify(d).slice(0, 900)}`;

export function fmtWatchlist(d: any): string {
  const s = arr(d, 'symbols');
  return s.length ? `Watchlist (${s.length}): ${s.map((x) => clean(typeof x === 'string' ? x : pick(x, 'symbol'), 20)).join(', ')}` : 'Watchlist khali hai.';
}

const META_KEYS = new Set(['age_sec', 'as_of', 'count', 'ts', 'timestamp', 'fresh', 'updated_at', 'ok', 'total', 'source', 'ttl']);
export interface QuoteRow { symbol: string; ltp: number; chgPct: number | null; ageSec: number | null }
const numOrNull = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};

/** Stockky quote cache -> rows. Accepts an array or a {SYMBOL: {...}} map; rows without a numeric price are dropped. */
export function parseQuotes(d: any): QuoteRow[] {
  let list: any[] = [];
  const q = d?.quotes ?? d;
  if (Array.isArray(q)) list = q;
  else if (q && typeof q === 'object') list = Object.entries(q).filter(([k]) => !META_KEYS.has(k.toLowerCase())).map(([k, v]) => (typeof v === 'object' && v ? { symbol: k, ...(v as object) } : { symbol: k, ltp: v }));
  const top = numOrNull(d?.age_sec);
  const rows: QuoteRow[] = [];
  for (const x of list) {
    const ltp = numOrNull(pick(x, 'ltp', 'price', 'last', 'last_price', 'close'));
    const sym = String(pick(x, 'symbol', 'ticker', 'name') ?? '').toUpperCase();
    if (ltp === null || !sym) continue; // metadata keys (age_sec, as_of...) are not quotes
    // Prefer Stockky's own change %. Else derive it from Stockky's own previous close (still Stockky's number, not KIRA's guess).
    let chg = numOrNull(pick(x, 'change_pct', 'pct_change', 'chg_pct', 'day_change_pct'));
    if (chg === null) {
      const prev = numOrNull(pick(x, 'prev_close', 'previous_close', 'prev_close_price', 'close_prev'));
      if (prev !== null && prev > 0) chg = Math.round(((ltp - prev) / prev) * 10_000) / 100;
    }
    rows.push({ symbol: sym, ltp, chgPct: chg, ageSec: numOrNull(pick(x, 'age_sec')) ?? top });
  }
  return rows;
}

/** Watchlist response -> upper-case symbols (strings or {symbol}). */
export function watchlistSymbols(d: any): string[] {
  return arr(d, 'symbols').map((x) => String(typeof x === 'string' ? x : pick(x, 'symbol') ?? '').toUpperCase()).filter((x) => /^[A-Z0-9&_-]{1,20}$/.test(x));
}

export function fmtQuoteRow(r: QuoteRow): string {
  return `${clean(r.symbol, 20)}: ${num(r.ltp)}${r.chgPct !== null ? ` (${num(r.chgPct)}%)` : ''} - ${fmtAge(r.ageSec)}`;
}

export function fmtQuotes(d: any, only?: string[]): string {
  const all = parseQuotes(d);
  if (!all.length) return unknownShape(d);
  return fmtRows(all, only);
}

export function fmtRows(all: QuoteRow[], only?: string[]): string {
  let rows = all;
  if (only?.length) rows = rows.filter((r) => only.includes(r.symbol));
  if (!rows.length) return 'In symbols ka bhav cache mein nahi mila.';
  return rows.slice(0, 25).map(fmtQuoteRow).join('\n');
}

const CUE_NAMES: Record<string, string> = { '^GSPC': 'S&P 500', '^IXIC': 'Nasdaq', 'BZ=F': 'Brent', 'DX-Y.NYB': 'Dollar index', 'INR=X': 'USD/INR', 'GC=F': 'Gold' };

/** Global cues: shape is unknown, so render {name: number | {price/change}} maps/arrays if they fit, else show raw (labelled). */
export function fmtGlobalCues(d: any): string {
  const src = d?.cues ?? d?.rows ?? d?.data ?? d;
  const entries: [string, any][] = Array.isArray(src)
    ? src.map((x, i) => [String(pick(x, 'name', 'symbol', 'label') ?? i), x])
    : src && typeof src === 'object' ? Object.entries(src) : [];
  const lines: string[] = [];
  for (const [k, v] of entries) {
    const price = numOrNull(typeof v === 'object' && v ? pick(v, 'ltp', 'price', 'last', 'value', 'close') : v);
    const chg = typeof v === 'object' && v ? numOrNull(pick(v, 'change_pct', 'pct_change', 'chg_pct', 'day_change_pct', 'change')) : null;
    const bar = typeof v === 'object' && v ? pick(v, 'bar_date') : undefined;
    if (price !== null) lines.push(`${clean(CUE_NAMES[k] ?? k, 24)}: ${num(price)}${chg !== null ? ` (${num(chg)}%)` : ''}${bar ? ` [${clean(bar, 10)}]` : ''}`);
  }
  if (lines.length) return lines.slice(0, 10).join('\n');
  return d === undefined || d === null ? 'Global cues nahi mile.' : unknownShape(d);
}

export function fmtPicks(d: any): string {
  const rows = arr(d, 'rows');
  if (!rows.length) return d?.count === 0 ? 'Pichhle 24 ghante mein koi hot pick nahi.' : unknownShape(d);
  const lines = rows.slice(0, 10).map((r) => `- ${clean(pick(r, 'symbol', 'ticker', 'stock'), 20)} | ${clean(pick(r, 'reason', 'signal', 'setup', 'note', 'summary', 'decision') || r?.decision || '', 100)}`);
  return `Hot picks (${rows.length}${d?.fresh === false ? ', data purana ho sakta hai' : ''}):\n${lines.join('\n')}\nGeneral info, not investment advice.`;
}

export function fmtAlerts(d: any): string {
  const a = arr(d, 'alerts');
  if (!a.length) return d?.count === 0 ? 'Koi price alert laga nahi hai.' : unknownShape(d);
  return `Price alerts (${a.length}):\n` + a.slice(0, 15).map((x) => `- ${clean(pick(x, 'symbol'), 20)} ${clean(pick(x, 'condition', 'direction', 'type') ?? '', 20)} ${num(pick(x, 'target_price', 'price', 'target', 'level'))}`).join('\n');
}

export function fmtPositions(d: any, label: string): string {
  const p = arr(d, 'positions', 'rows', 'items');
  if (!p.length) return `${label}: koi khuli position nahi.`;
  return `${label}\n` + p.slice(0, 20).map((x) =>
    `${clean(pick(x, 'symbol', 'ticker'), 20)} | qty ${num(pick(x, 'qty', 'quantity', 'qty_open'))} | avg ${num(pick(x, 'avg_price', 'avg_entry_price', 'entry_price', 'entry'))} | ltp ${num(pick(x, 'ltp', 'current_price', 'price'))} | pnl ${num(pick(x, 'pnl', 'unrealized_pnl'))}`).join('\n');
}

/** REAL portfolio from /kira/portfolio. Template only, never passed to a model. */
export function fmtKiraPortfolio(d: any): string {
  const asOfMs = Date.parse(d?.as_of ?? '');
  const stale = Number.isFinite(asOfMs) && Date.now() - asOfMs > 10 * 60_000 ? '\nDHYAN: ye data 10 minute se purana hai.' : '';
  const head = `REAL portfolio (Stockky) | as_of: ${Number.isFinite(asOfMs) ? formatISTShort(asOfMs) : 'pata nahi'}`;
  const body = fmtPositions(d, '').trim();
  const total = d?.total_pnl !== undefined ? `\nTotal PnL: ${num(d.total_pnl)}` : '';
  const missing = Number(d?.price_missing) > 0 ? `\n${num(d.price_missing)} position ka live bhav nahi mila (?), isliye total bhi ?.` : '';
  return `${head}\n${body}${total}${missing}${stale}`;
}

const asOfLine = (d: any): string => { const t = Date.parse(d?.as_of ?? ''); return `as_of: ${Number.isFinite(t) ? formatISTShort(t) : 'pata nahi'}`; };

/** REAL trades closed today from /kira/today. Template only, never passed to a model. */
export function fmtToday(d: any): string {
  if (typeof d?.closed !== 'number') return unknownShape(d);
  const head = `Aaj ke band trades (Real Trade) | ${asOfLine(d)}`;
  if (d.closed === 0) return `${head}\nAaj koi position band nahi hui.`;
  const lines = arr(d, 'trades').slice(0, 25).map((t) => `${clean(t?.symbol, 20)} | gross ${num(t?.gross_pnl)} | net ${num(t?.net_pnl)}`);
  return `${head}\n${lines.join('\n')}\nBand: ${num(d.closed)} (jeet ${num(d.winners)}, haar ${num(d.losers)}) | Gross: ${num(d.gross_pnl)} | Net: ${num(d.net_pnl)}`;
}

/** Open Position Stocks positions from /kira/positionstocks. Template only, never passed to a model. */
export function fmtScalp(d: any): string {
  if (!Array.isArray(d?.positions)) return unknownShape(d);
  const body = fmtPositions(d, '').trim();
  const total = d.positions.length ? `\nTotal PnL: ${num(d.total_pnl)}` : '';
  return `Position Stocks | ${asOfLine(d)}\n${body}${total}`;
}
