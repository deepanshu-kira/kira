import type { Env } from '../types.ts';
import { audit } from '../db.ts';
import { sget, quoteRows, StockkyOffline, StockkyNotConfigured } from '../stockky/client.ts';
import { watchlistSymbols, fmtAge, type QuoteRow } from '../stockky/format.ts';
import { isSymbol } from '../stockky/guard.ts';
import { istParts } from './schedule.ts';
import { proactive } from './notify.ts';

export type RuleKind = 'fall' | 'rise' | 'above' | 'below';
export interface Rule { id: number; kind: RuleKind; scope: string; value: number; once: number }
export interface Hit { rule: Rule; row: QuoteRow; chg: number | null; basis: 'stockky' | 'kira-ref' | 'price' }

export const MAX_RULES = 30;
export const MAX_QUOTE_AGE_SEC = 15 * 60;

/** Human sentence for a rule (also the approval preview). */
export function ruleText(r: Pick<Rule, 'kind' | 'scope' | 'value'>): string {
  const who = r.scope === 'watchlist' ? 'watchlist ka koi bhi stock' : r.scope;
  switch (r.kind) {
    case 'fall': return `${who} ${r.value}% ya zyada gire`;
    case 'rise': return `${who} ${r.value}% ya zyada chadhe`;
    case 'above': return `${r.scope} ${r.value} ya usse upar jaye`;
    default: return `${r.scope} ${r.value} ya usse neeche jaye`;
  }
}

export type ParsedRule = { ok: true; rule: { kind: RuleKind; scope: string; value: number; once: number } } | { ok: false; error: string };

/** kind: fall|rise (percent move today; symbol optional = whole watchlist) or above|below (price level; symbol required). */
export function buildRule(kindRaw: string, valueRaw: unknown, symbolRaw?: string): ParsedRule {
  const kind = String(kindRaw).toLowerCase() as RuleKind;
  if (!['fall', 'rise', 'above', 'below'].includes(kind)) return { ok: false, error: 'kind fall, rise, above ya below hona chahiye' };
  const value = Number(valueRaw);
  if (!Number.isFinite(value) || value <= 0) return { ok: false, error: 'value positive number honi chahiye' };
  const sym = (symbolRaw ?? '').trim().toUpperCase();
  const isPct = kind === 'fall' || kind === 'rise';
  if (isPct && value > 50) return { ok: false, error: 'percent 50 se zyada nahi ho sakta' };
  if (!isPct && value >= 10_000_000) return { ok: false, error: 'price bahut bada hai' };
  if (!isPct && !sym) return { ok: false, error: 'above/below ke liye symbol chahiye, jaise: /rule above RELIANCE 3000' };
  if (sym && sym !== 'WATCHLIST' && !isSymbol(sym)) return { ok: false, error: 'symbol galat hai' };
  const scope = !sym || sym === 'WATCHLIST' ? 'watchlist' : sym;
  if (!isPct && scope === 'watchlist') return { ok: false, error: 'price rule ek symbol par hi lagta hai' };
  return { ok: true, rule: { kind, scope, value, once: isPct ? 0 : 1 } };
}

/** "/rule fall 3 [SYMBOL]" | "/rule rise 5 [SYMBOL]" | "/rule above SYMBOL 3000" | "/rule below SYMBOL 1400" */
export function parseRuleCommand(args: string[]): ParsedRule {
  const [kind, a, b] = args;
  if (!kind) return { ok: false, error: 'Aise likho: /rule fall 3  |  /rule rise 5 TCS  |  /rule above RELIANCE 3000  |  /rule below INFY 1400' };
  const k = kind.toLowerCase();
  if (k === 'above' || k === 'below') return buildRule(k, b, a);
  return buildRule(k, a, b);
}

/** Pure: which rules fire for these quotes? `fired` holds "ruleId:SYMBOL" keys already sent today. */
export function evaluateRules(
  rules: Rule[], rows: QuoteRow[],
  opts: { watchlist: ReadonlySet<string> | null; refs: ReadonlyMap<string, number>; fired: ReadonlySet<string>; maxAgeSec?: number },
): { hits: Hit[]; stale: number; checked: number } {
  const maxAge = opts.maxAgeSec ?? MAX_QUOTE_AGE_SEC;
  const hits: Hit[] = [];
  let stale = 0, checked = 0;
  const bySymbol = new Map(rows.map((r) => [r.symbol, r]));
  for (const rule of rules) {
    let targets: QuoteRow[];
    if (rule.scope === 'watchlist') {
      if (!opts.watchlist) continue; // could not read the watchlist: do not guess
      targets = [...opts.watchlist].map((s) => bySymbol.get(s)).filter((x): x is QuoteRow => !!x);
    } else {
      const r = bySymbol.get(rule.scope);
      targets = r ? [r] : [];
    }
    for (const row of targets) {
      if (row.ageSec !== null && row.ageSec > maxAge) { stale++; continue; }
      checked++;
      if (opts.fired.has(`${rule.id}:${row.symbol}`)) continue;
      if (rule.kind === 'above' || rule.kind === 'below') {
        if (rule.kind === 'above' ? row.ltp >= rule.value : row.ltp <= rule.value) hits.push({ rule, row, chg: row.chgPct, basis: 'price' });
        continue;
      }
      let chg = row.chgPct, basis: Hit['basis'] = 'stockky';
      if (chg === null) {
        const ref = opts.refs.get(row.symbol);
        if (ref && ref > 0) { chg = ((row.ltp - ref) / ref) * 100; basis = 'kira-ref'; }
      }
      if (chg === null) continue;
      if (rule.kind === 'fall' ? chg <= -rule.value : chg >= rule.value) hits.push({ rule, row, chg, basis });
    }
  }
  return { hits, stale, checked };
}

const n2 = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** Fixed template. Several hits -> one message. */
export function fmtHits(hits: Hit[]): string {
  const lines = hits.slice(0, 10).map((h) => {
    const chg = h.chg !== null ? ` (${h.chg >= 0 ? '+' : ''}${n2(h.chg)}%${h.basis === 'kira-ref' ? ', KIRA ke din ke pehle bhav se' : ''})` : '';
    return `${h.row.symbol}: ${n2(h.row.ltp)}${chg} - ${fmtAge(h.row.ageSec)}\n  rule #${h.rule.id}: ${ruleText(h.rule)}`;
  });
  return `FRIDAY rule alert (${hits.length})\n${lines.join('\n')}${hits.length > 10 ? `\n...aur ${hits.length - 10}` : ''}\nGeneral info, not investment advice.`;
}

export async function activeRules(env: Env): Promise<Rule[]> {
  const { results } = await env.DB.prepare('SELECT id,kind,scope,value,once FROM rules WHERE active=1 ORDER BY id').all<Rule>();
  return results;
}

export async function addRule(env: Env, r: { kind: RuleKind; scope: string; value: number; once: number }): Promise<{ id: number } | { error: string }> {
  const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM rules WHERE active=1').first<{ n: number }>();
  if ((c?.n ?? 0) >= MAX_RULES) return { error: `Itne rules ho gaye (${MAX_RULES}). Pehle kuch hatao: /rule_del <id>` };
  const dup = await env.DB.prepare('SELECT id FROM rules WHERE active=1 AND kind=? AND scope=? AND value=?').bind(r.kind, r.scope, r.value).first<{ id: number }>();
  if (dup) return { id: dup.id };
  const ins = await env.DB.prepare('INSERT INTO rules(kind,scope,value,once,created_at) VALUES(?,?,?,?,?)').bind(r.kind, r.scope, r.value, r.once, Date.now()).run();
  return { id: Number(ins.meta.last_row_id) };
}

export async function deleteRule(env: Env, id: number): Promise<boolean> {
  const r = await env.DB.prepare('UPDATE rules SET active=0 WHERE id=? AND active=1').bind(id).run();
  return (r.meta.changes ?? 0) === 1;
}

/**
 * One poll (called every 5 minutes while the market is open). Plain code: no AI call.
 * Costs at most 2 Stockky fetches (quotes, watchlist) and none when there are no rules.
 */
export async function pollRules(env: Env): Promise<{ fired: number }> {
  const rules = await activeRules(env);
  if (!rules.length) return { fired: 0 };
  const day = istParts().day;

  let rows: QuoteRow[];
  let watchlist: Set<string> | null = null;
  try {
    if (rules.some((r) => r.scope === 'watchlist')) watchlist = new Set(watchlistSymbols(await sget(env, '/api/watchlist')));
    rows = await quoteRows(env, [...rules.map((r) => r.scope).filter((x) => x !== 'watchlist'), ...(watchlist ?? [])]);
  } catch (e) {
    if (e instanceof StockkyOffline || e instanceof StockkyNotConfigured) return { fired: 0 }; // the offline watcher already tells Boss
    throw e;
  }
  if (!rows.length) return { fired: 0 };

  // Day-start reference price, only for percent rules whose quote carries no change %.
  const needRef = rules.some((r) => r.kind === 'fall' || r.kind === 'rise') && rows.some((r) => r.chgPct === null);
  const refs = new Map<string, number>();
  if (needRef) {
    const wanted = rows.filter((r) => r.chgPct === null && (!watchlist || watchlist.has(r.symbol) || rules.some((x) => x.scope === r.symbol))).slice(0, 60);
    if (wanted.length) await env.DB.batch(wanted.map((r) => env.DB.prepare('INSERT OR IGNORE INTO day_ref(symbol,day,price) VALUES(?,?,?)').bind(r.symbol, day, r.ltp)));
    const { results } = await env.DB.prepare('SELECT symbol,price FROM day_ref WHERE day=?').bind(day).all<{ symbol: string; price: number }>();
    for (const x of results) refs.set(x.symbol, x.price);
  }
  const { results: firedRows } = await env.DB.prepare('SELECT rule_id,symbol FROM rule_fires WHERE day=?').bind(day).all<{ rule_id: number; symbol: string }>();
  const fired = new Set(firedRows.map((f) => `${f.rule_id}:${f.symbol}`));

  const { hits, stale, checked } = evaluateRules(rules, rows, { watchlist, refs, fired });

  if (!hits.length) {
    // Only complain (once a day) when EVERY relevant quote was too old to judge.
    if (stale > 0 && checked === 0) {
      const key = `rules_stale_${day}`;
      const ins = await env.DB.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').bind(key, '1').run();
      if ((ins.meta.changes ?? 0) === 1) await proactive(env, 'rules', 'FRIDAY: Stockky ke bhav 15 minute se purane hain, isliye rules abhi check nahi ho paye. Main purane bhav par alert nahi bhejti.', 'normal');
    }
    return { fired: 0 };
  }

  // Claim each (rule, symbol, day) first, so a retry or overlapping tick can never send the same alert twice.
  const claims = await env.DB.batch(hits.map((h) => env.DB.prepare('INSERT OR IGNORE INTO rule_fires(rule_id,symbol,day,ts) VALUES(?,?,?,?)').bind(h.rule.id, h.row.symbol, day, Date.now())));
  const won = hits.filter((_, i) => (claims[i].meta.changes ?? 0) === 1);
  if (!won.length) return { fired: 0 };
  const onceIds = [...new Set(won.filter((h) => h.rule.once === 1).map((h) => h.rule.id))];
  if (onceIds.length) await env.DB.batch(onceIds.map((id) => env.DB.prepare('UPDATE rules SET active=0 WHERE id=?').bind(id)));
  await proactive(env, 'rules', fmtHits(won), 'normal');
  await audit(env, 'rule_alert', 'L0', 'sent', `hits=${won.length}`);
  return { fired: won.length };
}
