import type { Env } from '../types.ts';
import { sget, healthCheck, StockkyOffline, StockkyNotConfigured, StockkyHttp } from './client.ts';
import { fmtKiraPortfolio, fmtPositions, fmtQuotes, fmtWatchlist, fmtPicks } from './format.ts';
import { isSymbol } from './guard.ts';
import { audit } from '../db.ts';

/** Friendly sentence for every failure; never a guess. */
export function stockError(e: unknown): string {
  if (e instanceof StockkyNotConfigured) return 'Stockky abhi jura nahi hai (STOCKKY_BASE_URL / KIRA_READ_KEY secrets chahiye).';
  if (e instanceof StockkyOffline) return 'Stockky offline hai Boss. Main aankde nahi bana sakti.';
  if (e instanceof StockkyHttp) return `Stockky ne ${e.status} diya. Router/route shayad abhi install nahi hua.`;
  throw e;
}

const NL_PORTFOLIO = /^\s*(mera\s+|real\s+|demo\s+)?(portfolio|positions?)\b/i;

/** Returns a reply if the text is a Stockky command (handled WITHOUT any AI call), else null. */
export async function stockCommand(env: Env, text: string): Promise<string | null> {
  const [cmd, ...rest] = text.trim().split(/\s+/);
  const prefix = env.STOCKKY_KIRA_PREFIX || '/realtrade/kira';
  try {
    if (cmd === '/stockky') {
      const h = await healthCheck(env);
      return h.ok ? `Stockky online (${h.via}).` : `Stockky offline hai (${h.via}).`;
    }
    if (cmd === '/portfolio' || NL_PORTFOLIO.test(text)) {
      const wantDemo = /demo|paper/i.test(rest.join(' ') + ' ' + text);
      if (!wantDemo && env.KIRA_READ_KEY) {
        const d = await sget(env, `${prefix}/portfolio`, { kira: true });
        await audit(env, 'stock_portfolio', 'L0', 'real-ok');
        return fmtKiraPortfolio(d);
      }
      const d = await sget(env, '/realtrade/positions/DEMO');
      await audit(env, 'stock_portfolio', 'L0', 'demo-ok');
      return fmtPositions(d, 'DEMO (paper) positions' + (env.KIRA_READ_KEY ? '' : ' - REAL ke liye /kira router chahiye'));
    }
    if (cmd === '/watchlist') return fmtWatchlist(await sget(env, '/api/watchlist'));
    if (cmd === '/picks') return fmtPicks(await sget(env, '/api/stockky-hot/table?hours=24'));
    if (cmd === '/quote') {
      const sym = (rest[0] ?? '').toUpperCase();
      if (!isSymbol(sym)) return 'Aise likho: /quote RELIANCE';
      return fmtQuotes(await sget(env, '/api/quotes/bulk-cache'), [sym]);
    }
  } catch (e) { return stockError(e); }
  return null;
}
