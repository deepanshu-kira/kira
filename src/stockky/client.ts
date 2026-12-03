import type { Env } from '../types.ts';
import { isAllowedPath, isSymbol } from './guard.ts';
import { parseQuotes, type QuoteRow } from './format.ts';

export class StockkyOffline extends Error {}
export class StockkyNotConfigured extends Error {}
export class StockkyHttp extends Error { status: number; constructor(s: number) { super(`stockky http ${s}`); this.status = s; } }

/** Read-only GET. `kira:true` sends the separate KIRA_READ_KEY (never an admin token). */
export async function sget(env: Env, pathAndQuery: string, opts: { kira?: boolean } = {}): Promise<any> {
  if (!env.STOCKKY_BASE_URL) throw new StockkyNotConfigured();
  if (!isAllowedPath(pathAndQuery, env.STOCKKY_KIRA_PREFIX || '/realtrade/kira')) throw new Error('path not allowed by KIRA guard');
  if (opts.kira && !env.KIRA_READ_KEY) throw new StockkyNotConfigured();
  let res: Response;
  try {
    res = await fetch(env.STOCKKY_BASE_URL.replace(/\/$/, '') + pathAndQuery, {
      method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10_000),
      headers: { accept: 'application/json', ...(opts.kira ? { 'x-kira-key': env.KIRA_READ_KEY! } : {}) },
    });
  } catch { throw new StockkyOffline(); }
  if (res.status >= 500) throw new StockkyOffline();
  if (!res.ok) throw new StockkyHttp(res.status);
  const text = (await res.text()).slice(0, 300_000);
  try { return JSON.parse(text); } catch { throw new StockkyHttp(502); }
}

/** Liveness: /kira/health when the key exists, else the open watchlist route (known to exist). */
export async function healthCheck(env: Env): Promise<{ ok: boolean; via: string }> {
  const prefix = env.STOCKKY_KIRA_PREFIX || '/realtrade/kira';
  try {
    if (env.KIRA_READ_KEY) { await sget(env, `${prefix}/health`, { kira: true }); return { ok: true, via: 'kira/health' }; }
    await sget(env, '/api/watchlist'); return { ok: true, via: 'watchlist' };
  } catch (e) {
    if (e instanceof StockkyNotConfigured) throw e;
    // a 404 on /kira/health means "router not installed yet", not "offline"
    if (e instanceof StockkyHttp && e.status === 404) return { ok: true, via: 'kira router missing (404)' };
    return { ok: false, via: String(e instanceof Error ? e.message : e) };
  }
}

/**
 * Quote rows. With the KIRA key, asks only for the wanted symbols (/kira/quotes, 100 at a time): the whole cache can be
 * larger than sget reads. Without the key, or while that route is not deployed (404), reads the open bulk cache.
 */
export async function quoteRows(env: Env, symbols: string[]): Promise<QuoteRow[]> {
  const wanted = [...new Set(symbols.filter(isSymbol))];
  if (env.KIRA_READ_KEY && wanted.length) {
    const prefix = env.STOCKKY_KIRA_PREFIX || '/realtrade/kira';
    try {
      const rows: QuoteRow[] = [];
      for (let i = 0; i < wanted.length && i < 300; i += 100) {
        rows.push(...parseQuotes(await sget(env, `${prefix}/quotes?symbols=${wanted.slice(i, i + 100).map(encodeURIComponent).join(',')}`, { kira: true })));
      }
      return rows;
    } catch (e) { if (!(e instanceof StockkyHttp && e.status === 404)) throw e; }
  }
  return parseQuotes(await sget(env, '/api/data-feed/bulk-cache'));
}
