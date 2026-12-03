import type { Tool } from '../tools/registry.ts';
import { numArg, randInt, trim } from './util.ts';

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const two = (n: number) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''));
const three = (n: number) => (n >= 100 ? ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + two(n % 100) : '') : two(n));
export function inWords(n: number): string {
  if (n === 0) return 'zero';
  const parts: string[] = []; let x = n;
  for (const [div, name] of [[10_000_000, 'crore'], [100_000, 'lakh'], [1000, 'thousand']] as [number, string][]) { const q = Math.floor(x / div); if (q) { parts.push((q >= 100 && name === 'crore' ? inWords(q) : three(q)) + ' ' + name); x %= div; } }
  if (x) parts.push(three(x)); return parts.join(' ');
}

export const numberWords: Tool = {
  name: 'skill_number_words', level: 'L0',
  description: 'Write a whole number in words (Indian system: lakh, crore). Useful for cheques.',
  schema: { number: { type: 'number', required: true } },
  run: async (_e, a) => { const n = Math.round(Number(a.number)); return n < 0 || n > 99_999_999_999 ? 'Number 0 se 99,999,999,999 ke beech chahiye.' : `${n} = ${inWords(n)}`; },
};

export const dice: Tool = {
  name: 'skill_dice', level: 'L0',
  description: 'Roll dice. count (1-10, default 1) and sides (default 6).',
  schema: { count: { type: 'number' }, sides: { type: 'number' } },
  run: async (_e, a) => {
    const c = Math.min(10, Math.max(1, Math.round(numArg(a.count, 1)))), s = Math.min(1000, Math.max(2, Math.round(numArg(a.sides, 6))));
    const r = Array.from({ length: c }, () => randInt(s) + 1); return `Dice (${c}d${s}): ${r.join(', ')}${c > 1 ? ` | total ${r.reduce((x, y) => x + y, 0)}` : ''}`;
  },
};

export const randomNumber: Tool = {
  name: 'skill_random_number', level: 'L0',
  description: 'Random whole number between min and max (inclusive).',
  schema: { min: { type: 'number', required: true }, max: { type: 'number', required: true } },
  run: async (_e, a) => { const lo = Math.ceil(Number(a.min)), hi = Math.floor(Number(a.max)); return hi < lo || hi - lo > 4e9 ? 'Range sahi nahi hai.' : `Random number: ${lo + randInt(hi - lo + 1)}`; },
};

export const pickOne: Tool = {
  name: 'skill_pick_one', level: 'L0',
  description: 'Pick one option fairly at random from a comma-separated list ("pizza, burger, biryani").',
  schema: { options: { type: 'string', required: true, maxLen: 400 } },
  run: async (_e, a) => { const o = String(a.options).split(/[,|\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 50); return o.length < 2 ? 'Kam se kam 2 options chahiye.' : `Meri pasand: ${o[randInt(o.length)]}`; },
};

export const passwordGen: Tool = {
  name: 'skill_password', level: 'L0',
  description: 'Generate a strong random password (length 8-64, default 16). Shown once; never saved.',
  schema: { length: { type: 'number' }, symbols: { type: 'string', maxLen: 5 } },
  run: async (_e, a) => {
    const n = Math.min(64, Math.max(8, Math.round(numArg(a.length, 16))));
    const pools = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', ...(String(a.symbols ?? 'yes').toLowerCase().startsWith('n') ? [] : ['!@#$%&*?'])];
    const all = pools.join(''); const out = pools.map((p) => p[randInt(p.length)]);
    while (out.length < n) out.push(all[randInt(all.length)]);
    for (let i = out.length - 1; i > 0; i--) { const j = randInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return `Password: ${out.join('')}  (Ise kahin save karlo; KIRA ise yaad nahi rakhti.)`;
  },
};

export const bmi: Tool = {
  name: 'skill_bmi', level: 'L0',
  description: 'BMI from weight in kg and height in cm. General info only, not medical advice.',
  schema: { weight_kg: { type: 'number', required: true }, height_cm: { type: 'number', required: true } },
  run: async (_e, a) => {
    const w = Number(a.weight_kg), h = Number(a.height_cm) / 100; if (w < 10 || w > 400 || h < 0.5 || h > 2.6) return 'Weight (kg) aur height (cm) sahi dijiye.';
    const b = w / (h * h); const cat = b < 18.5 ? 'kam vazan' : b < 25 ? 'normal' : b < 30 ? 'zyada vazan' : 'motapa';
    return `BMI ${trim(b, 1)} (${cat}). Healthy range ke liye is height par ${trim(18.5 * h * h, 1)}-${trim(24.9 * h * h, 1)} kg. (Sirf jaankari, doctor ki salah nahi.)`;
  },
};

export const textStats: Tool = {
  name: 'skill_text_stats', level: 'L0',
  description: 'Count words, characters, sentences and reading time of a text.',
  schema: { text: { type: 'string', required: true, maxLen: 500 } },
  run: async (_e, a) => { const t = String(a.text); const w = t.trim().split(/\s+/).filter(Boolean).length; return `${w} shabd, ${t.length} akshar, ${(t.match(/[.!?।]+/g) ?? []).length || 1} vaakya. Padhne mein ~${Math.max(1, Math.round(w / 200 * 60))} second.`; },
};

export const textCase: Tool = {
  name: 'skill_text_case', level: 'L1',
  description: 'Change text case: mode upper, lower, title, or slug.',
  schema: { text: { type: 'string', required: true, maxLen: 400 }, mode: { type: 'string', required: true, maxLen: 8 } },
  run: async (_e, a) => {
    const t = String(a.text), m = String(a.mode).toLowerCase();
    if (m === 'upper') return t.toUpperCase(); if (m === 'lower') return t.toLowerCase();
    if (m === 'title') return t.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
    if (m === 'slug') return t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return 'mode upper, lower, title ya slug ho.';
  },
};

export const tipsTool: Tool = {
  name: 'skill_decide', level: 'L0',
  description: 'Yes/No or Magic-8 style fun answer when Boss wants a random decision.',
  schema: {},
  run: async () => ['Haan, bilkul.', 'Nahi, rehne do.', 'Pehle thoda aur soch lo.', 'Mera dil kehta hai haan.', 'Aaj nahi, kal dekhte hain.'][randInt(5)],
};

export const everydayTools: Tool[] = [numberWords, dice, randomNumber, pickOne, passwordGen, bmi, textStats, textCase, tipsTool];

export const fun: Tool = {
  name: 'skill_fun', level: 'L0',
  description: 'Light fun: kind "joke", "motivation" or "fact" (one short line in Hinglish).',
  schema: { kind: { type: 'string', maxLen: 12 } },
  run: async (_e, a) => {
    const k = String(a.kind ?? 'joke').toLowerCase();
    const J = ['Teacher: 2 aur 2 kitne? Student: Sir, kharidna hai ya bechna?', 'Wifi ne kaha: tum mujhse door ho, signal kam hai. Maine kaha: pehle password to batao.', 'Alarm bola utho! Neend boli: 5 minute aur. Dono ki dosti kabhi nahi tooti.', 'Exam se pehle: sab aata hai. Exam mein: kya aata hai?'];
    const M = ['Chhota kadam roz uthao, manzil khud paas aa jaati hai.', 'Aaj ka kaam kal par mat taalo, kal ka khud ka kaam hoga.', 'Girna galti nahi hai, wahin ruk jaana galti hai.', 'Discipline wahi karata hai jo motivation ke khatam hone par bhi chalta hai.'];
    const F = ['Shahad kabhi kharab nahi hota.', 'Octopus ke 3 dil hote hain.', 'Kele mein thodi si radioactivity hoti hai, par bilkul safe.'];
    const list = k.startsWith('mot') ? M : k.startsWith('fac') ? F : J; return list[randInt(list.length)];
  },
};

everydayTools.push(fun);
