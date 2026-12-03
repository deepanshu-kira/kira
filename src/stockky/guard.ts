// Hard allowlist: KIRA can only GET these exact Stockky paths. Everything else is refused in code,
// whatever the AI or a webhook text asks for.
export const BLOCKED_RE = /\/(arm|disarm|emergency-pause|close-all|manual-order|approvals|risk-config|dhan|auth|call|notify)(\/|$|\?)|\/api\/trades/i;

export const OPEN_PATHS = [
  '/api/stockky-hot/table',
  '/api/watchlist',
  '/api/price-alerts',
  '/api/data-feed/bulk-cache',
  '/api/market/global-cues',
  '/realtrade/positions/DEMO', // DEMO only; REAL needs admin login and is never called directly
];
export const KIRA_ENDPOINTS = ['health', 'portfolio', 'today', 'positionstocks', 'quote', 'quotes', 'watchlist', 'signals'];

export function isAllowedPath(pathAndQuery: string, kiraPrefix: string): boolean {
  if (BLOCKED_RE.test(pathAndQuery)) return false;
  const [path, query = ''] = pathAndQuery.split('?');
  if (!/^[A-Za-z0-9=&_.,%-]*$/.test(query)) return false;
  const prefix = kiraPrefix.replace(/\/$/, '');
  if (OPEN_PATHS.includes(path)) return true;
  return KIRA_ENDPOINTS.some((e) => path === `${prefix}/${e}`);
}

export const isSymbol = (s: string) => /^[A-Z0-9&_-]{1,20}$/.test(s);
