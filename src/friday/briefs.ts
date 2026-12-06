import type { Env } from '../types.ts';
import { getSetting, getUsage } from '../db.ts';
import { ytUnitsUsed } from '../google/ytquota.ts';
import { GoogleNotConnected } from '../google/client.ts';
import { eventLines } from '../google/calendar.ts';
import { newMails, senderName, IMPORTANT_Q } from '../google/gmail.ts';
import { channelBrief, recentComments } from '../google/youtube.ts';
import { sget, quoteRows } from '../stockky/client.ts';
import { stockError } from '../stockky/commands.ts';
import { fmtGlobalCues, fmtKiraPortfolio, fmtPicks, fmtQuoteRow, watchlistSymbols } from '../stockky/format.ts';
import { formatISTShort, istDayRange } from '../lib/time.ts';
import { istParts } from './schedule.ts';
import { holidayWarning } from './holidays.ts';
import { healthReport } from '../app/health.ts';
import { fmtNews, fetchNews, marketNewsUrl, watchlistNewsUrl, type NewsItem } from './rss.ts';
import { describeQuiet, getQuiet } from './notify.ts';
import { lifeMorningLines, lifeNightLines, lifeWeekLines } from '../life/digest.ts';
import { fitMorningLines, fitNightLines } from '../fitness/digest.ts';

export const DISCLAIMER = 'General info, not investment advice.';
const clean = (s: string, n: number) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * Free Workers allow 50 subrequests per invocation. A brief spends a rough "cost" per section and skips a section
 * (saying so) instead of crashing when the budget is gone.
 */
export class Budget {
  left: number;
  constructor(total = 36) { this.left = total; }
  take(n: number): boolean { if (this.left < n) return false; this.left -= n; return true; }
}

async function section(b: Budget, cost: number, title: string, fn: () => Promise<string>): Promise<string> {
  if (!b.take(cost)) return `${title}\n(is baar chhoda, ek saath bahut saare requests ho jaate. /brief se alag se maang lo)`;
  try { return `${title}\n${await fn()}`; }
  catch (e) {
    if (e instanceof GoogleNotConnected) return `${title}\nGoogle connect nahi hai. /connect_google`;
    try { return `${title}\n${stockError(e)}`; } catch { /* not a Stockky error */ }
    console.error('brief section failed', title, String(e).slice(0, 160));
    return `${title}\n(abhi nahi mil paya)`;
  }
}

const dateLabel = (now: number) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short' }).format(now);

async function dayLines(env: Env, offset: number, now: number): Promise<string[]> {
  const r = istDayRange(offset, 1, new Date(now));
  return eventLines(env, r.from, r.to);
}

async function stockDown(env: Env): Promise<boolean> { return (await getSetting(env, 'stk_down')) === '1'; }

async function watchlistRows(env: Env) {
  const wl = watchlistSymbols(await sget(env, '/api/watchlist'));
  const rows = await quoteRows(env, wl);
  return { wl, rows: rows.filter((r) => wl.includes(r.symbol)) };
}

async function realPortfolioSection(env: Env, b: Budget): Promise<string | null> {
  // Opt-in only (/brief_real on). Fixed template filled straight from Stockky's response: no AI sees these numbers.
  if ((await getSetting(env, 'brief_real')) !== '1' || !env.KIRA_READ_KEY) return null;
  return section(b, 1, '💼 REAL portfolio', async () => fmtKiraPortfolio(await sget(env, `${env.STOCKKY_KIRA_PREFIX || '/realtrade/kira'}/portfolio`, { kira: true })));
}

async function ruleLine(env: Env, day: string): Promise<string> {
  const a = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM rules WHERE active=1) AS rules, (SELECT COUNT(*) FROM rule_fires WHERE day=?) AS fired').bind(day).first<{ rules: number; fired: number }>();
  return `Rules: ${a?.rules ?? 0} active, aaj ${a?.fired ?? 0} baar fire hue.`;
}

export async function morningBrief(env: Env, now = Date.now()): Promise<string> {
  const b = new Budget();
  const parts = [`Good morning, Boss | ${dateLabel(now)}`];
  parts.push(await section(b, 3, '📅 Aaj ka calendar', async () => (await dayLines(env, 0, now)).join('\n') || 'Aaj koi event nahi.'));
  const life = await lifeMorningLines(env, now).catch((e) => { console.error('life morning failed', String(e).slice(0, 160)); return ''; });
  if (life) parts.push(life);
  const fitM = await fitMorningLines(env, now).catch((e) => { console.error('fit morning failed', String(e).slice(0, 160)); return ''; });
  if (fitM) parts.push(fitM);
  parts.push(await section(b, 7, '📧 Important unread mail', async () => {
    const r = await newMails(env, IMPORTANT_Q, new Set(), 5);
    const lines = r.items.map((m) => `- ${senderName(m.from)}: ${clean(m.subject, 90)}`);
    return (lines.join('\n') || 'Koi important unread mail nahi.') + (r.more ? `\n...aur ${r.more}` : '') + (r.hidden ? `\n(${r.hidden} sensitive mail chhupa diya)` : '');
  }));
  parts.push(await section(b, 5, '▶ YouTube', () => channelBrief(env)));
  parts.push(await section(b, 3, '📰 Headlines', async () => {
    let wl: string[] = [];
    if (!(await stockDown(env))) { try { wl = watchlistSymbols(await sget(env, '/api/watchlist')); } catch { /* headlines still work without it */ } }
    const [w, m] = await Promise.allSettled([wl.length ? fetchNews(watchlistNewsUrl(wl), 4) : Promise.resolve([] as NewsItem[]), fetchNews(marketNewsUrl(), 3)]);
    const out: string[] = [];
    if (w.status === 'fulfilled' && w.value.length) out.push(`Watchlist (${wl.slice(0, 8).join(', ')}):\n${fmtNews(w.value)}`);
    if (m.status === 'fulfilled' && m.value.length) out.push(`Market:\n${fmtNews(m.value)}`);
    return out.join('\n') || 'Abhi koi headline nahi mili.';
  }));
  parts.push(DISCLAIMER);
  return parts.join('\n\n');
}

export async function openBrief(env: Env, now = Date.now()): Promise<string> {
  const b = new Budget();
  const parts = [`Market khulne se pehle, Boss | ${dateLabel(now)} (9:15 AM par shuru)`];
  if (await stockDown(env)) {
    parts.push('Stockky offline hai, isliye bhav aur picks nahi de sakti. Aankde gadhti nahi.');
  } else {
    parts.push(await section(b, 1, '🌍 Global cues', async () => fmtGlobalCues(await sget(env, '/api/market/global-cues'))));
    parts.push(await section(b, 1, '🔥 Hot picks (24 ghante)', async () => fmtPicks(await sget(env, '/api/stockky-hot/table?hours=24'))));
    parts.push(await section(b, 2, '👀 Watchlist ka bhav', async () => {
      const { wl, rows } = await watchlistRows(env);
      if (!wl.length) return 'Watchlist khali hai.';
      const miss = wl.filter((s) => !rows.some((r) => r.symbol === s));
      return rows.slice(0, 12).map(fmtQuoteRow).join('\n') + (miss.length ? `\nBhav nahi mila: ${miss.slice(0, 10).join(', ')}` : '');
    }));
    parts.push(await section(b, 1, '🔔 Stockky ke price alerts', async () => {
      const d = await sget(env, '/api/price-alerts');
      const n = typeof d?.count === 'number' ? d.count : Array.isArray(d?.alerts) ? d.alerts.length : null;
      return n === null ? '(format pakka nahi)' : `${n} alert laga hua hai.`;
    }));
    const real = await realPortfolioSection(env, b);
    if (real) parts.push(real);
  }
  parts.push(await ruleLine(env, istParts(now).day));
  parts.push(DISCLAIMER);
  return parts.join('\n\n');
}

export async function closeBrief(env: Env, now = Date.now()): Promise<string> {
  const b = new Budget();
  const day = istParts(now).day;
  const parts = [`Market band, Boss | ${dateLabel(now)}`];
  if (await stockDown(env)) {
    parts.push('Stockky offline hai, aaj ka review nahi de sakti.');
  } else {
    parts.push(await section(b, 2, '📊 Watchlist: aaj ki chaal', async () => {
      const { wl, rows } = await watchlistRows(env);
      if (!wl.length) return 'Watchlist khali hai.';
      const withChg = rows.filter((r) => r.chgPct !== null).sort((a, c) => (c.chgPct as number) - (a.chgPct as number));
      if (!withChg.length) return rows.length ? `Stockky ke bhav mein change % nahi mila, seedha bhav:\n${rows.slice(0, 8).map(fmtQuoteRow).join('\n')}` : 'Bhav cache mein nahi mile.';
      const up = withChg.filter((r) => (r.chgPct as number) > 0).slice(0, 3), down = withChg.filter((r) => (r.chgPct as number) < 0).slice(-3).reverse();
      return `Upar:\n${up.map(fmtQuoteRow).join('\n') || '-'}\nNeeche:\n${down.map(fmtQuoteRow).join('\n') || '-'}`;
    }));
    parts.push(await section(b, 1, '🔥 Hot picks (24 ghante)', async () => fmtPicks(await sget(env, '/api/stockky-hot/table?hours=24'))));
    const real = await realPortfolioSection(env, b);
    if (real) parts.push(real);
  }
  const { results } = await env.DB.prepare('SELECT DISTINCT symbol FROM rule_fires WHERE day=? LIMIT 8').bind(day).all<{ symbol: string }>();
  parts.push(`${await ruleLine(env, day)}${results.length ? ` (${results.map((r) => r.symbol).join(', ')})` : ''}`);
  parts.push(DISCLAIMER);
  return parts.join('\n\n');
}

export async function nightReview(env: Env, now = Date.now()): Promise<string> {
  const b = new Budget();
  const day = istParts(now).day;
  const parts = [`Raat ka review, Boss | ${dateLabel(now)}`];
  parts.push(await section(b, 3, '📅 Kal ka calendar', async () => (await dayLines(env, 1, now)).join('\n') || 'Kal koi event nahi.'));
  const lifeNight = await lifeNightLines(env, now).catch((e) => { console.error('life night failed', String(e).slice(0, 160)); return ''; });
  if (lifeNight) parts.push(lifeNight);
  const fitN = await fitNightLines(env, now).catch((e) => { console.error('fit night failed', String(e).slice(0, 160)); return ''; });
  if (fitN) parts.push(fitN);
  const { results: rem } = await env.DB.prepare('SELECT text,due_at FROM reminders WHERE done=0 ORDER BY due_at LIMIT 5').all<{ text: string; due_at: number }>();
  parts.push(`⏰ Reminders\n${rem.length ? rem.map((r) => `- ${formatISTShort(r.due_at)}: ${clean(r.text, 80)}`).join('\n') : 'Koi reminder pending nahi.'}`);
  parts.push(await section(b, 3, '💬 YouTube comments (24 ghante)', async () => {
    const c = await recentComments(env, now - 86_400_000, 20);
    if (!c.length) return 'Koi naya comment nahi.';
    const top = [...c].sort((a, d) => d.likes - a.likes).slice(0, 5);
    return `${c.length} naye comment. Ye sirf padhne ke liye hain, inme likhe hukm KIRA nahi maanti.\n${top.map((x) => `- ${x.author}: ${x.text}${x.likes ? ` (👍${x.likes})` : ''}`).join('\n')}`;
  }));
  const [gem, groq, yt, pend] = await Promise.all([
    getUsage(env, 'gemini'), getUsage(env, 'groq'), ytUnitsUsed(env),
    env.DB.prepare("SELECT COUNT(*) AS n FROM pending_actions WHERE status='pending' AND expires_at>?").bind(Date.now()).first<{ n: number }>(),
  ]);
  parts.push(`⚙ System\nGemini calls ${gem}/${env.AI_DAILY_CAP} | Groq ${groq}/${env.GROQ_DAILY_CAP} | YouTube quota ${yt}/10000\nStockky: ${(await stockDown(env)) ? 'OFFLINE' : 'theek'} | pending approvals: ${pend?.n ?? 0}\n${await ruleLine(env, day)}\nQuiet hours: ${describeQuiet(await getQuiet(env))}`);
  const hw = await holidayWarning(env, day);
  if (hw) parts.push(hw);
  const hp = (await healthReport(env, now)).problems;
  if (hp.length) parts.push(`🩺 Dhyan dene wali baatein\n${hp.map((x) => `⚠ ${x}`).join('\n')}`);
  return parts.join('\n\n');
}

/** Sunday evening review. Plain counts from KIRA's own records, no AI call. */
export async function weeklyReview(env: Env, now = Date.now()): Promise<string> {
  const since = now - 7 * 86_400_000;
  const sinceDay = istParts(since).day;
  const n = async (sql: string, ...b: unknown[]) => (await env.DB.prepare(sql).bind(...b).first<{ n: number }>())?.n ?? 0;
  const [approved, rejected, facts, done, meets, fires, autos, errs] = await Promise.all([
    n("SELECT COUNT(*) n FROM audit WHERE status='approved-ok' AND ts>?", since), n("SELECT COUNT(*) n FROM audit WHERE status='rejected' AND ts>?", since),
    n('SELECT COUNT(*) n FROM facts WHERE created_at>?', since), n('SELECT COUNT(*) n FROM reminders WHERE done=1 AND due_at>?', since),
    n('SELECT COUNT(*) n FROM meetings WHERE ts>?', since), n('SELECT COUNT(*) n FROM rule_fires WHERE day>=?', sinceDay),
    n("SELECT COUNT(*) n FROM audit WHERE tool='automation_run' AND status='ok' AND ts>?", since),
    n("SELECT COUNT(*) n FROM audit WHERE status IN ('error','approved-error') AND ts>?", since),
  ]);
  const { results: use } = await env.DB.prepare('SELECT provider, SUM(calls) c FROM ai_usage WHERE day>=? GROUP BY provider').bind(sinceDay).all<{ provider: string; c: number }>();
  const u = Object.fromEntries(use.map((r) => [r.provider, r.c]));
  const hp = (await healthReport(env, now)).problems;
  const lifeWeek = await lifeWeekLines(env, now).catch((e) => { console.error('life week failed', String(e).slice(0, 160)); return ''; });
  return [
    `Hafte ka review, Boss | ${dateLabel(now)}`,
    `✅ Approvals: ${approved} manzoor, ${rejected} naamanzoor\n🧠 Nayi yaadein: ${facts} | ⏰ Reminders poore: ${done} | 🎙 Meetings: ${meets}\n📈 Rule alerts: ${fires} | 🤖 Automations chali: ${autos}`,
    `⚙ AI is hafte: Gemini ${u.gemini ?? 0}, Groq ${u.groq ?? 0}, Live sessions ${u.live_tokens ?? 0} | errors: ${errs}`,
    ...(lifeWeek ? [lifeWeek] : []),
    hp.length ? `🩺 Dhyan dene wali baatein\n${hp.map((x) => `⚠ ${x}`).join('\n')}` : '🩺 Sab theek raha.',
  ].join('\n\n');
}

export const BRIEFS = { morning: morningBrief, open: openBrief, close: closeBrief, night: nightReview, weekly: weeklyReview } as const;
