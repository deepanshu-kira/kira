import type { Tool } from '../tools/registry.ts';
import { trim } from './util.ts';

/** Safe maths: our own tokenizer + recursive-descent parser. No eval, no Function. */
export function evalExpr(src: string): number {
  const s = src.toLowerCase().replace(/,/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/(?<=[\d)])\s*x\s*(?=[\d(.])/g, '*').replace(/\bpi\b/g, String(Math.PI));
  let i = 0;
  const ws = () => { while (s[i] === ' ') i++; };
  const fns: Record<string, (x: number) => number> = { sqrt: Math.sqrt, abs: Math.abs, ln: Math.log, log: Math.log10, sin: (x) => Math.sin(x * Math.PI / 180), cos: (x) => Math.cos(x * Math.PI / 180), tan: (x) => Math.tan(x * Math.PI / 180), round: Math.round, floor: Math.floor, ceil: Math.ceil };
  function num(): number {
    ws();
    if (s[i] === '(') { i++; const v = add(); ws(); if (s[i] !== ')') throw new Error('bracket band nahi'); i++; return v; }
    if (s[i] === '-') { i++; return -pow(); }
    if (s[i] === '+') { i++; return pow(); }
    const name = /^[a-z]+/.exec(s.slice(i));
    if (name) {
      const f = fns[name[0]]; if (!f) throw new Error(`'${name[0]}' samajh nahi aaya`);
      i += name[0].length; ws(); if (s[i] !== '(') throw new Error('bracket chahiye'); i++; const v = add(); ws(); if (s[i] !== ')') throw new Error('bracket band nahi'); i++; return f(v);
    }
    const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/.exec(s.slice(i));
    if (!m) throw new Error('expression samajh nahi aaya');
    i += m[0].length; return Number(m[0]);
  }
  function pct(): number { let v = num(); ws(); while (s[i] === '%') { i++; v /= 100; ws(); } return v; }
  function pow(): number { const b = pct(); ws(); if (s[i] === '^' || (s[i] === '*' && s[i + 1] === '*')) { i += s[i] === '^' ? 1 : 2; return Math.pow(b, pow()); } return b; }
  function mul(): number {
    let v = pow();
    for (;;) { ws(); const c = s[i]; if (c === '*' && s[i + 1] !== '*') { i++; v *= pow(); } else if (c === '/') { i++; const d = pow(); if (d === 0) throw new Error('zero se bhaag nahi hota'); v /= d; } else if (c === 'm' && s.slice(i, i + 3) === 'mod') { i += 3; v %= pow(); } else return v; }
  }
  function add(): number { let v = mul(); for (;;) { ws(); const c = s[i]; if (c === '+') { i++; v += mul(); } else if (c === '-') { i++; v -= mul(); } else return v; } }
  const out = add(); ws();
  if (i < s.length) throw new Error('expression adhoora ya galat hai');
  if (!Number.isFinite(out)) throw new Error('jawab bahut bada hai');
  return out;
}

export const calculator: Tool = {
  name: 'skill_calculator', level: 'L0',
  description: 'Exact maths. expression e.g. "(1250*18)/100" or "2400*15%". Supports + - * / ^ % mod sqrt() abs() ln() log() sin() cos() round().',
  schema: { expression: { type: 'string', required: true, maxLen: 200 } },
  run: async (_e, a) => { try { return `${String(a.expression)} = ${trim(evalExpr(String(a.expression)), 8)}`; } catch (e) { return `Hisaab nahi ho paya: ${(e as Error).message}`; } },
};
