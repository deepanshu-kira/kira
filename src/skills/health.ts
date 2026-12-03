import type { Tool } from '../tools/registry.ts';
import { numArg, trim } from './util.ts';
import { parseDay } from './timeskills.ts';

export const calories: Tool = {
  name: 'skill_calories', level: 'L0',
  description: 'Daily calorie need (BMR/TDEE, Mifflin-St Jeor). weight_kg, height_cm, age, sex (male/female), activity (low/medium/high). General info only.',
  schema: { weight_kg: { type: 'number', required: true }, height_cm: { type: 'number', required: true }, age: { type: 'number', required: true }, sex: { type: 'string', required: true, maxLen: 8 }, activity: { type: 'string', maxLen: 8 } },
  run: async (_e, a) => {
    const w = Number(a.weight_kg), h = Number(a.height_cm), ag = Number(a.age), male = String(a.sex).toLowerCase().startsWith('m');
    if (w < 20 || w > 300 || h < 100 || h > 250 || ag < 15 || ag > 100) return 'Weight, height aur age sahi dijiye (15+ saal).';
    const bmr = 10 * w + 6.25 * h - 5 * ag + (male ? 5 : -161);
    const act = String(a.activity ?? 'medium').toLowerCase(), f = act.startsWith('l') ? 1.375 : act.startsWith('h') ? 1.725 : 1.55;
    return `BMR ${trim(bmr, 0)} kcal, roz ki zaroorat (${act.startsWith('l') ? 'kam' : act.startsWith('h') ? 'zyada' : 'madhyam'} activity) lagbhag ${trim(bmr * f, 0)} kcal. (Sirf jaankari, doctor/dietician ki salah nahi.)`;
  },
};

export const water: Tool = {
  name: 'skill_water', level: 'L0',
  description: 'Rough daily water intake from weight in kg. General info only.',
  schema: { weight_kg: { type: 'number', required: true } },
  run: async (_e, a) => { const w = Number(a.weight_kg); return w < 10 || w > 300 ? 'Sahi weight dijiye.' : `Lagbhag ${trim(w * 0.033, 1)} litre paani roz (garmi/kasrat mein zyada). Sirf andaaza.`; },
};

const SIGNS: [number, number, string, string][] = [[1, 20, 'Capricorn', 'मकर'], [2, 19, 'Aquarius', 'कुंभ'], [3, 20, 'Pisces', 'मीन'], [4, 20, 'Aries', 'मेष'], [5, 21, 'Taurus', 'वृषभ'], [6, 21, 'Gemini', 'मिथुन'], [7, 23, 'Cancer', 'कर्क'], [8, 23, 'Leo', 'सिंह'], [9, 23, 'Virgo', 'कन्या'], [10, 23, 'Libra', 'तुला'], [11, 22, 'Scorpio', 'वृश्चिक'], [12, 22, 'Sagittarius', 'धनु']];
export const zodiac: Tool = {
  name: 'skill_zodiac', level: 'L0',
  description: 'Western sun sign (with Hindi rashi name) from a date YYYY-MM-DD. Not Vedic astrology.',
  schema: { date: { type: 'string', required: true, maxLen: 10 } },
  run: async (_e, a) => {
    const t = parseDay(String(a.date)); if (t === null) return 'Tareekh YYYY-MM-DD format mein do.';
    const d = new Date(t), m = d.getUTCMonth() + 1, day = d.getUTCDate();
    const cur = SIGNS[m - 1]; const sign = day >= cur[1] ? SIGNS[m % 12] : cur;
    return `${a.date}: ${sign[2]} / ${sign[3]} (pashchimi sun sign; Vedic rashi alag hoti hai).`;
  },
};

export const moonPhase: Tool = {
  name: 'skill_moon_phase', level: 'L0',
  description: 'Moon phase and approx age for a date (default today). Optional date YYYY-MM-DD.',
  schema: { date: { type: 'string', maxLen: 10 } },
  run: async (_e, a) => {
    const ms = a.date ? parseDay(String(a.date)) : Date.now(); if (ms === null) return 'Tareekh YYYY-MM-DD format mein do.';
    const SYN = 29.530588853, age = (((ms - Date.UTC(2000, 0, 6, 18, 14)) / 86_400_000) % SYN + SYN) % SYN;
    const names = ['Amavasya (new moon)', 'Badhta chand (waxing crescent)', 'Pehli quarter', 'Badhta gibbous', 'Poornima (full moon)', 'Ghatta gibbous', 'Aakhri quarter', 'Ghatta crescent'];
    return `Chand ki umr ~${trim(age, 1)} din: ${names[Math.floor((age / SYN) * 8 + 0.5) % 8]}. Roshni ~${Math.round((1 - Math.cos((2 * Math.PI * age) / SYN)) * 50)}%.`;
  },
};

const CITY: Record<string, [number, number]> = { delhi: [28.61, 77.21], mumbai: [19.08, 72.88], lucknow: [26.85, 80.95], kolkata: [22.57, 88.36], chennai: [13.08, 80.27], bengaluru: [12.97, 77.59], bangalore: [12.97, 77.59], hyderabad: [17.39, 78.49], pune: [18.52, 73.86], jaipur: [26.91, 75.79], ahmedabad: [23.02, 72.57], patna: [25.59, 85.14], bhopal: [23.26, 77.41], kanpur: [26.45, 80.33], varanasi: [25.32, 83.01], agra: [27.18, 78.01], noida: [28.54, 77.39], gurgaon: [28.46, 77.03], chandigarh: [30.73, 76.78], indore: [22.72, 75.86] };
/** NOAA-style sunrise/sunset (minutes after IST midnight). */
export function sunTimes(lat: number, lon: number, dayMs: number): { rise: number; set: number } | null {
  const rad = Math.PI / 180, n = Math.floor((dayMs - Date.UTC(2000, 0, 1, 12)) / 86_400_000) + 1;
  const g = 357.5291 + 0.98560028 * n, q = 280.459 + 0.98564736 * n;
  const nrm = (x: number) => ((x % 360) + 360) % 360;
  const L = nrm(q + 1.915 * Math.sin(g * rad) + 0.02 * Math.sin(2 * g * rad));
  const eps = 23.439 - 0.0000004 * n, dec = Math.asin(Math.sin(eps * rad) * Math.sin(L * rad));
  const ra = nrm(Math.atan2(Math.cos(eps * rad) * Math.sin(L * rad), Math.cos(L * rad)) / rad);
  let d = nrm(q) - ra; if (d > 180) d -= 360; if (d < -180) d += 360;
  const eqt = 4 * d;
  const cosH = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec));
  if (cosH < -1 || cosH > 1) return null;
  const H = Math.acos(cosH) / rad, noonUtc = 720 - 4 * lon - eqt;
  return { rise: noonUtc - 4 * H + 330, set: noonUtc + 4 * H + 330 };
}
const hm = (m: number) => { const x = Math.round(((m % 1440) + 1440) % 1440); const h = Math.floor(x / 60); return `${((h + 11) % 12) + 1}:${String(x % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

export const sun: Tool = {
  name: 'skill_sun', level: 'L0',
  description: 'Sunrise and sunset (IST) for a big Indian city name, or latitude+longitude. Date optional (YYYY-MM-DD, default today).',
  schema: { place: { type: 'string', maxLen: 30 }, lat: { type: 'number' }, lon: { type: 'number' }, date: { type: 'string', maxLen: 10 } },
  run: async (_e, a) => {
    const c = a.place ? CITY[String(a.place).toLowerCase().replace(/[^a-z]/g, '')] : undefined;
    const lat = c ? c[0] : numArg(a.lat, NaN), lon = c ? c[1] : numArg(a.lon, NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 'Bade Indian shehar ka naam ya lat+lon do.';
    const day = a.date ? parseDay(String(a.date)) : parseDay(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()));
    if (day === null) return 'Tareekh YYYY-MM-DD format mein do.';
    const s = sunTimes(lat, lon, day); if (!s) return 'Yahan us din suraj nikalta/doobta nahi.';
    return `${a.place ?? `${lat},${lon}`}: suryoday ${hm(s.rise)}, suryast ${hm(s.set)} (IST, andaaza ±3 min).`;
  },
};

export const healthTools: Tool[] = [calories, water, zodiac, moonPhase, sun];
