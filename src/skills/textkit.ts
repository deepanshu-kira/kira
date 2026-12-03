import type { Tool } from '../tools/registry.ts';
import { numArg, trim } from './util.ts';

const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (s: string) => btoa(String.fromCharCode(...enc.encode(s)));
const unb64 = (s: string) => dec.decode(Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0)));
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export const encode: Tool = {
  name: 'skill_encode', level: 'L1',
  description: 'Text utility. op: base64_encode, base64_decode, url_encode, url_decode, sha256, reverse, palindrome.',
  schema: { op: { type: 'string', required: true, maxLen: 14 }, text: { type: 'string', required: true, maxLen: 500 } },
  run: async (_e, a) => {
    const t = String(a.text), op = String(a.op).toLowerCase();
    try {
      if (op === 'base64_encode') return b64(t);
      if (op === 'base64_decode') return unb64(t);
      if (op === 'url_encode') return encodeURIComponent(t);
      if (op === 'url_decode') return decodeURIComponent(t);
      if (op === 'sha256') return hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
      if (op === 'reverse') return [...t].reverse().join('');
      if (op === 'palindrome') { const c = [...t.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '')]; return c.length && c.join('') === c.reverse().join('') ? 'Haan, palindrome hai.' : 'Nahi, palindrome nahi hai.'; }
    } catch { return 'Ye text is op ke liye sahi nahi hai.'; }
    return 'op: base64_encode, base64_decode, url_encode, url_decode, sha256, reverse ya palindrome.';
  },
};

export const uuid: Tool = { name: 'skill_uuid', level: 'L0', description: 'Generate a random UUID.', schema: {}, run: async () => crypto.randomUUID() };

export const baseConvert: Tool = {
  name: 'skill_base_convert', level: 'L0',
  description: 'Convert a whole number between bases 2-36 (binary, octal, hex...). value as text, from_base, to_base.',
  schema: { value: { type: 'string', required: true, maxLen: 40 }, from_base: { type: 'number', required: true }, to_base: { type: 'number', required: true } },
  run: async (_e, a) => {
    const f = Math.round(Number(a.from_base)), t = Math.round(Number(a.to_base)), v = String(a.value).trim().toLowerCase();
    if (f < 2 || f > 36 || t < 2 || t > 36) return 'Base 2 se 36 ke beech ho.';
    const digits = '0123456789abcdefghijklmnopqrstuvwxyz'.slice(0, f);
    if (!v || ![...v].every((c) => digits.includes(c))) return `'${a.value}' base ${f} mein sahi number nahi hai.`;
    let n = 0n; for (const c of v) n = n * BigInt(f) + BigInt(digits.indexOf(c));
    return `${v} (base ${f}) = ${n.toString(t)} (base ${t})`;
  },
};

const ROMAN: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
export const roman: Tool = {
  name: 'skill_roman', level: 'L0',
  description: 'Number (1-3999) to Roman numerals, or a Roman numeral text to number.',
  schema: { value: { type: 'string', required: true, maxLen: 20 } },
  run: async (_e, a) => {
    const v = String(a.value).trim().toUpperCase();
    if (/^\d+$/.test(v)) { let n = Number(v); if (n < 1 || n > 3999) return '1 se 3999 tak.'; let o = ''; for (const [x, s] of ROMAN) while (n >= x) { o += s; n -= x; } return `${v} = ${o}`; }
    if (/^[IVXLCDM]+$/.test(v)) { let n = 0; const m: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }; for (let i = 0; i < v.length; i++) n += m[v[i]] < (m[v[i + 1]] ?? 0) ? -m[v[i]] : m[v[i]]; return `${v} = ${n}`; }
    return 'Number ya Roman text do.';
  },
};

export const stats: Tool = {
  name: 'skill_stats', level: 'L0',
  description: 'Statistics of a list of numbers (comma separated): count, sum, mean, median, min, max, std deviation.',
  schema: { numbers: { type: 'string', required: true, maxLen: 500 } },
  run: async (_e, a) => {
    const n = String(a.numbers).split(/[,\s;]+/).filter(Boolean).map(Number);
    if (n.length < 1 || n.length > 200 || n.some((x) => !Number.isFinite(x))) return 'Numbers comma se alag karke do (max 200).';
    const s = [...n].sort((x, y) => x - y), sum = n.reduce((x, y) => x + y, 0), mean = sum / n.length;
    const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
    const sd = Math.sqrt(n.reduce((x, y) => x + (y - mean) ** 2, 0) / n.length);
    return `Count ${n.length}, jod ${trim(sum)}, average ${trim(mean, 4)}, median ${trim(med)}, min ${trim(s[0])}, max ${trim(s[s.length - 1])}, std dev ${trim(sd, 4)}.`;
  },
};

export const primeCheck: Tool = {
  name: 'skill_prime', level: 'L0',
  description: 'Is a number prime? Gives prime factors (n up to 1e12).',
  schema: { n: { type: 'number', required: true } },
  run: async (_e, a) => {
    let n = Math.round(Number(a.n)); if (n < 2 || n > 1e12) return '2 se 1e12 ke beech number do.';
    const orig = n, f: number[] = [];
    for (let p = 2; p * p <= n; p += p === 2 ? 1 : 2) while (n % p === 0) { f.push(p); n /= p; }
    if (n > 1) f.push(n);
    return f.length === 1 ? `${orig} prime hai.` : `${orig} prime nahi hai. Factors: ${f.join(' x ')}.`;
  },
};

export const timestamp: Tool = {
  name: 'skill_timestamp', level: 'L0',
  description: 'Unix timestamp (seconds or ms) to IST date-time, or "now" for the current timestamp.',
  schema: { value: { type: 'string', required: true, maxLen: 16 } },
  run: async (_e, a) => {
    const v = String(a.value).trim().toLowerCase();
    if (v === 'now') return `Abhi ka unix timestamp: ${Math.floor(Date.now() / 1000)}`;
    let n = Number(v); if (!Number.isFinite(n) || n < 0) return 'Sahi timestamp ya "now" do.';
    if (n < 1e11) n *= 1000;
    const d = new Date(n); if (isNaN(d.getTime())) return 'Timestamp bahut bada hai.';
    return `${v} = ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'full', timeStyle: 'medium' }).format(d)} IST`;
  },
};

export const color: Tool = {
  name: 'skill_color', level: 'L0',
  description: 'Convert a color: hex like #22d3ee to RGB, or r,g,b to hex.',
  schema: { value: { type: 'string', required: true, maxLen: 20 } },
  run: async (_e, a) => {
    const v = String(a.value).trim();
    const h = /^#?([0-9a-f]{6})$/i.exec(v);
    if (h) { const n = parseInt(h[1], 16); return `#${h[1].toLowerCase()} = rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; }
    const r = /^(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})$/.exec(v);
    if (r && [r[1], r[2], r[3]].every((x) => Number(x) <= 255)) return `rgb(${r[1]}, ${r[2]}, ${r[3]}) = #${[r[1], r[2], r[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
    return 'Hex (#RRGGBB) ya "r,g,b" do.';
  },
};

export const jsonFmt: Tool = {
  name: 'skill_json', level: 'L1',
  description: 'Validate and pretty-print a short JSON text.',
  schema: { text: { type: 'string', required: true, maxLen: 500 } },
  run: async (_e, a) => { try { return JSON.stringify(JSON.parse(String(a.text)), null, 2); } catch (e) { return `JSON galat hai: ${(e as Error).message}`; } },
};

export const textTools: Tool[] = [encode, uuid, baseConvert, roman, stats, primeCheck, timestamp, color, jsonFmt];
void numArg;
