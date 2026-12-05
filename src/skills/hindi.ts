import type { Tool } from '../tools/registry.ts';
import { istDateKey } from '../lib/time.ts';
import { parseDay } from './timeskills.ts';

export const H99 = ('शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पंचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे').split(' ');

/** 0..99,999,999,999 in Hindi words (Indian system). */
export function hindiWords(n: number): string {
  if (n === 0) return H99[0];
  const parts: string[] = []; let x = n;
  for (const [div, name] of [[10_000_000, 'करोड़'], [100_000, 'लाख'], [1000, 'हज़ार'], [100, 'सौ']] as [number, string][]) {
    const q = Math.floor(x / div);
    if (q) { parts.push((div === 10_000_000 && q >= 100 ? hindiWords(q) : H99[q]) + ' ' + name); x %= div; }
  }
  if (x) parts.push(H99[x]);
  return parts.join(' ');
}

export const hindiNumber: Tool = {
  name: 'skill_hindi_number', level: 'L0',
  description: 'Write a whole number in Hindi words (e.g. 123456 -> एक लाख तेईस हज़ार चार सौ छप्पन).',
  schema: { number: { type: 'number', required: true } },
  run: async (_e, a) => { const n = Math.round(Number(a.number)); return n < 0 || n > 99_999_999_999 ? 'Number 0 se 99,999,999,999 ke beech chahiye.' : `${n} = ${hindiWords(n)}`; },
};

const WD = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
const MON = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];

export const hindiDate: Tool = {
  name: 'skill_hindi_date', level: 'L0',
  description: 'A date written in Hindi (weekday, day, month, year). Optional date YYYY-MM-DD, default today (IST).',
  schema: { date: { type: 'string', maxLen: 10 } },
  run: async (_e, a) => {
    const t = a.date ? parseDay(String(a.date)) : parseDay(istDateKey());
    if (t === null) return 'Tareekh YYYY-MM-DD format mein chahiye.';
    const d = new Date(t); return `${WD[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  },
};

export const hindiTools: Tool[] = [hindiNumber, hindiDate];
