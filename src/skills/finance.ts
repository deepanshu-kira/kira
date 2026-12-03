import type { Tool } from '../tools/registry.ts';
import { indian, numArg, rs, trim } from './util.ts';

export const gstCalc: Tool = {
  name: 'skill_gst', level: 'L0',
  description: 'GST maths. mode "add" (amount excludes GST) or "remove" (amount includes GST). rate in % (default 18).',
  schema: { amount: { type: 'number', required: true }, rate: { type: 'number' }, mode: { type: 'string', maxLen: 8 } },
  run: async (_e, a) => {
    const amt = Number(a.amount), r = numArg(a.rate, 18);
    if (amt < 0 || r < 0 || r > 100) return 'Amount ya rate sahi nahi hai.';
    if (String(a.mode ?? 'add').toLowerCase().startsWith('rem')) { const base = amt * 100 / (100 + r); return `Total ${rs(amt)} mein GST ${r}%: base ${rs(base)}, GST ${rs(amt - base)} (CGST/SGST ${rs((amt - base) / 2)} each).`; }
    const g = amt * r / 100; return `${rs(amt)} + GST ${r}% = ${rs(amt + g)} (GST ${rs(g)}; CGST/SGST ${rs(g / 2)} each).`;
  },
};

export const emiCalc: Tool = {
  name: 'skill_emi', level: 'L0',
  description: 'Loan EMI. principal in rupees, annual_rate in %, years (or months).',
  schema: { principal: { type: 'number', required: true }, annual_rate: { type: 'number', required: true }, years: { type: 'number' }, months: { type: 'number' } },
  run: async (_e, a) => {
    const P = Number(a.principal), n = Math.round(a.months ? Number(a.months) : numArg(a.years, 0) * 12), r = Number(a.annual_rate) / 1200;
    if (P <= 0 || n <= 0 || r < 0 || n > 600) return 'Principal, rate aur samay sahi dijiye (max 50 saal).';
    const emi = r === 0 ? P / n : P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
    return `EMI ${rs(emi)} / mahina, ${n} mahine. Kul bhugtan ${rs(emi * n)}, byaaj ${rs(emi * n - P)}.`;
  },
};

export const sipCalc: Tool = {
  name: 'skill_sip', level: 'L0',
  description: 'SIP future value. monthly amount, expected annual_rate %, years. Only an estimate, not a promise.',
  schema: { monthly: { type: 'number', required: true }, annual_rate: { type: 'number', required: true }, years: { type: 'number', required: true } },
  run: async (_e, a) => {
    const m = Number(a.monthly), y = Number(a.years), r = Number(a.annual_rate) / 1200, n = Math.round(y * 12);
    if (m <= 0 || n <= 0 || n > 600 || r < 0) return 'Amount, rate aur saal sahi dijiye.';
    const fv = r === 0 ? m * n : m * ((Math.pow(1 + r, n) - 1) / r) * (1 + r);
    return `${rs(m)}/mahina ${trim(y, 2)} saal, ${a.annual_rate}% par: lagbhag ${rs(fv)}. Jama ${rs(m * n)}, kamai ${rs(fv - m * n)}. (Sirf andaaza, guarantee nahi.)`;
  },
};

export const compoundCalc: Tool = {
  name: 'skill_compound', level: 'L0',
  description: 'Lump-sum growth. principal, annual_rate %, years, optional compounds_per_year (default 1). Gives final amount and CAGR check.',
  schema: { principal: { type: 'number', required: true }, annual_rate: { type: 'number', required: true }, years: { type: 'number', required: true }, compounds_per_year: { type: 'number' } },
  run: async (_e, a) => {
    const P = Number(a.principal), r = Number(a.annual_rate) / 100, y = Number(a.years), k = Math.max(1, Math.round(numArg(a.compounds_per_year, 1)));
    if (P <= 0 || y <= 0 || y > 100 || r < 0) return 'Sahi value dijiye.';
    const A = P * Math.pow(1 + r / k, k * y); return `${rs(P)} par ${a.annual_rate}% se ${trim(y, 2)} saal baad: ${rs(A)} (kamai ${rs(A - P)}).`;
  },
};

export const percentCalc: Tool = {
  name: 'skill_percent', level: 'L0',
  description: 'Percent helper. "of": X% of Y. "change": % change from value to value2. "what": value is what % of value2. "discount": price after discount % (value=price, value2=discount%).',
  schema: { op: { type: 'string', required: true, maxLen: 10 }, value: { type: 'number', required: true }, value2: { type: 'number', required: true } },
  run: async (_e, a) => {
    const v = Number(a.value), w = Number(a.value2); const op = String(a.op).toLowerCase();
    if (op === 'of') return `${trim(v)}% of ${trim(w)} = ${trim(v * w / 100)}`;
    if (op === 'change') return w === 0 && v === 0 ? 'Koi badlaav nahi.' : v === 0 ? 'Shuruaati value 0 hai, % nahi nikalta.' : `${trim(v)} se ${trim(w)}: ${trim((w - v) / Math.abs(v) * 100, 2)}% ${w >= v ? 'badhot' : 'kami'}.`;
    if (op === 'what') return w === 0 ? 'Doosri value 0 nahi ho sakti.' : `${trim(v)} is ${trim(v / w * 100, 2)}% of ${trim(w)}`;
    if (op === 'discount') return `${rs(v)} par ${trim(w)}% chhoot: dena hai ${rs(v * (1 - w / 100))} (bachat ${rs(v * w / 100)}).`;
    return 'op "of", "change", "what" ya "discount" hona chahiye.';
  },
};

export const positionSize: Tool = {
  name: 'skill_position_size', level: 'L0',
  description: 'Trade risk maths (NOT a trade order). capital, risk_pct of capital, entry price, stop price -> max quantity and loss. Only computes.',
  schema: { capital: { type: 'number', required: true }, risk_pct: { type: 'number', required: true }, entry: { type: 'number', required: true }, stop: { type: 'number', required: true }, target: { type: 'number' } },
  run: async (_e, a) => {
    const cap = Number(a.capital), rp = Number(a.risk_pct), en = Number(a.entry), st = Number(a.stop);
    if (cap <= 0 || rp <= 0 || rp > 100 || en <= 0 || st <= 0 || en === st) return 'Capital, risk %, entry aur stop sahi (alag-alag) dijiye.';
    const risk = cap * rp / 100, per = Math.abs(en - st), qty = Math.floor(risk / per);
    let s = `Risk ${rs(risk)} (${rp}%). Har share par jokhim ${rs(per)}. Max quantity ${indian(qty, 0)}, lagat ${rs(qty * en)} (${trim(qty * en / cap * 100, 1)}% capital).`;
    if (a.target) { const rr = Math.abs(Number(a.target) - en) / per; s += ` Reward:Risk = ${trim(rr, 2)}:1.`; }
    return s + ' (Sirf hisaab hai, salah nahi.)';
  },
};

export const profitLoss: Tool = {
  name: 'skill_profit_loss', level: 'L0',
  description: 'Profit/loss on a trade: buy price, sell price (or current), quantity, optional brokerage_per_order in rupees (both sides).',
  schema: { buy: { type: 'number', required: true }, sell: { type: 'number', required: true }, qty: { type: 'number', required: true }, brokerage_per_order: { type: 'number' } },
  run: async (_e, a) => {
    const b = Number(a.buy), s = Number(a.sell), q = Number(a.qty), fee = numArg(a.brokerage_per_order, 0) * 2;
    if (b <= 0 || s <= 0 || q <= 0) return 'Buy, sell aur qty sahi dijiye.';
    const gross = (s - b) * q, net = gross - fee;
    return `Gross ${gross >= 0 ? 'faayda' : 'nuksaan'} ${rs(Math.abs(gross))} (${trim((s - b) / b * 100, 2)}%).${fee ? ` Brokerage ${rs(fee)} ke baad net ${net >= 0 ? 'faayda' : 'nuksaan'} ${rs(Math.abs(net))}.` : ''} (Tax/charges alag.)`;
  },
};

export const averagePrice: Tool = {
  name: 'skill_avg_price', level: 'L0',
  description: 'Average buy price after buying more. qty1, price1 (existing) and qty2, price2 (new).',
  schema: { qty1: { type: 'number', required: true }, price1: { type: 'number', required: true }, qty2: { type: 'number', required: true }, price2: { type: 'number', required: true } },
  run: async (_e, a) => {
    const q1 = Number(a.qty1), p1 = Number(a.price1), q2 = Number(a.qty2), p2 = Number(a.price2);
    if (q1 < 0 || q2 < 0 || q1 + q2 <= 0) return 'Quantity sahi dijiye.';
    return `Kul ${indian(q1 + q2, 0)} share, average ${rs((q1 * p1 + q2 * p2) / (q1 + q2))}.`;
  },
};

export const splitBill: Tool = {
  name: 'skill_split_bill', level: 'L0',
  description: 'Split a bill among people with optional tip %.',
  schema: { amount: { type: 'number', required: true }, people: { type: 'number', required: true }, tip_pct: { type: 'number' } },
  run: async (_e, a) => {
    const amt = Number(a.amount), n = Math.round(Number(a.people)), tip = numArg(a.tip_pct, 0);
    if (amt <= 0 || n < 1 || n > 200) return 'Amount aur logon ki sankhya sahi dijiye.';
    const tot = amt * (1 + tip / 100); return `Kul ${rs(tot)}${tip ? ` (tip ${tip}% ke saath)` : ''}, ${n} logon mein: ${rs(tot / n)} per person.`;
  },
};

export const financeTools: Tool[] = [gstCalc, emiCalc, sipCalc, compoundCalc, percentCalc, positionSize, profitLoss, averagePrice, splitBill];

export const cagrCalc: Tool = {
  name: 'skill_cagr', level: 'L0',
  description: 'CAGR (yearly growth rate) from start value, end value and years.',
  schema: { start: { type: 'number', required: true }, end: { type: 'number', required: true }, years: { type: 'number', required: true } },
  run: async (_e, a) => {
    const s = Number(a.start), e = Number(a.end), y = Number(a.years);
    if (s <= 0 || e <= 0 || y <= 0 || y > 100) return 'Start, end aur saal sahi (0 se bade) dijiye.';
    return `${rs(s)} se ${rs(e)} tak ${trim(y, 2)} saal mein: CAGR ${trim((Math.pow(e / s, 1 / y) - 1) * 100, 2)}% per saal. Kul badhat ${trim((e / s - 1) * 100, 1)}%.`;
  },
};

export const fdCalc: Tool = {
  name: 'skill_fd', level: 'L0',
  description: 'Fixed deposit maturity. principal, annual_rate %, years, optional compounds_per_year (default 4 = quarterly).',
  schema: { principal: { type: 'number', required: true }, annual_rate: { type: 'number', required: true }, years: { type: 'number', required: true }, compounds_per_year: { type: 'number' } },
  run: async (_e, a) => {
    const P = Number(a.principal), r = Number(a.annual_rate) / 100, y = Number(a.years), k = Math.max(1, Math.round(numArg(a.compounds_per_year, 4)));
    if (P <= 0 || y <= 0 || y > 50 || r < 0) return 'Principal, rate aur saal sahi dijiye.';
    const A = P * Math.pow(1 + r / k, k * y); return `FD ${rs(P)}, ${a.annual_rate}%, ${trim(y, 2)} saal: maturity ${rs(A)}, byaaj ${rs(A - P)}. (TDS/tax alag.)`;
  },
};

export const rdCalc: Tool = {
  name: 'skill_rd', level: 'L0',
  description: 'Recurring deposit maturity. monthly deposit, annual_rate %, months (quarterly compounding, bank style).',
  schema: { monthly: { type: 'number', required: true }, annual_rate: { type: 'number', required: true }, months: { type: 'number', required: true } },
  run: async (_e, a) => {
    const m = Number(a.monthly), n = Math.round(Number(a.months)), r = Number(a.annual_rate) / 100;
    if (m <= 0 || n <= 0 || n > 240 || r < 0) return 'Amount, rate aur mahine sahi dijiye.';
    let total = 0; for (let i = 1; i <= n; i++) total += m * Math.pow(1 + r / 4, 4 * ((n - i + 1) / 12));
    return `RD ${rs(m)}/mahina, ${n} mahine, ${a.annual_rate}%: maturity lagbhag ${rs(total)} (jama ${rs(m * n)}, byaaj ${rs(total - m * n)}).`;
  },
};

export const stopTarget: Tool = {
  name: 'skill_target_levels', level: 'L0',
  description: 'Stop-loss and target price levels from entry price, stop % and reward:risk ratio (default 2). Only computes, not a trade order.',
  schema: { entry: { type: 'number', required: true }, stop_pct: { type: 'number', required: true }, rr: { type: 'number' }, side: { type: 'string', maxLen: 5 } },
  run: async (_e, a) => {
    const en = Number(a.entry), sp = Number(a.stop_pct), rr = numArg(a.rr, 2); const short = String(a.side ?? 'buy').toLowerCase().startsWith('s');
    if (en <= 0 || sp <= 0 || sp >= 100 || rr <= 0) return 'Entry, stop % aur RR sahi dijiye.';
    const risk = en * sp / 100, stop = short ? en + risk : en - risk, tgt = short ? en - risk * rr : en + risk * rr;
    return `${short ? 'Short' : 'Buy'} entry ${rs(en)}: stop-loss ${rs(stop)} (${sp}%), target ${rs(tgt)} (RR ${trim(rr, 2)}:1). (Sirf hisaab, salah nahi.)`;
  },
};

financeTools.push(cagrCalc, fdCalc, rdCalc, stopTarget);
