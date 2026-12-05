import { getSetting } from '../db.ts';
import { getLocation } from '../lib/location.ts';
import type { Tool } from '../tools/registry.ts';
import { getJson, rs, trim } from './util.ts';

// Read-only skills that call a few FIXED public APIs (no key, no secrets). Any failure becomes a friendly sentence, never a crash.
const WX: Record<number, string> = { 0: 'saaf aasmaan', 1: 'zyadatar saaf', 2: 'thode baadal', 3: 'baadal chhaye', 45: 'kohra', 48: 'kohra', 51: 'halki phuhar', 53: 'phuhar', 55: 'tez phuhar', 61: 'halki baarish', 63: 'baarish', 65: 'tez baarish', 71: 'halki baraf', 73: 'baraf', 75: 'tez baraf', 80: 'baarish ki bauchhar', 81: 'bauchhar', 82: 'tez bauchhar', 95: 'bijli ke saath toofan', 96: 'toofan aur ole', 99: 'toofan aur ole' };
const fail = (what: string) => `${what} abhi nahi mil paya (internet ya service ka masla). Thodi der baad try karo.`;

export const weather: Tool = {
  name: 'skill_weather', level: 'L0',
  description: 'Current weather and 3-day forecast for any city (name in "place"; empty = Boss\'s live location or saved home_city). Live data.',
  schema: { place: { type: 'string', maxLen: 60 } },
  run: async (e, a) => {
    try {
      const place = String(a.place ?? '').trim();
      const here = !place ? await getLocation(e) : null; // no city said: use Boss's live phone location first
      const home = !place && !here ? (await getSetting(e, 'pref_home_city')) || '' : '';
      if (!place && !here && !home) return 'Kaun sa shehar? Bolo, ya phone app kholke Location ki permission do to main tumhari location se bata dungi.';
      const g = here ? null : await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place || home)}&count=1`);
      const p = here ? { latitude: here.lat, longitude: here.lon, name: here.place?.split(',')[1]?.trim() || here.place || 'Yahan', admin1: '' } : g?.results?.[0];
      if (!p) return `'${place || home}' shehar nahi mila.`;
      const w = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3`);
      const c = w.current, d = w.daily; if (!c || !d) return fail('Mausam');
      const days = [0, 1, 2].map((i) => `${i === 0 ? 'aaj' : i === 1 ? 'kal' : 'parso'} ${Math.round(d.temperature_2m_min[i])}-${Math.round(d.temperature_2m_max[i])}°C, baarish ${d.precipitation_probability_max[i] ?? 0}%`).join(' | ');
      return `${p.name}${p.admin1 ? ', ' + p.admin1 : ''}: abhi ${Math.round(c.temperature_2m)}°C (mehsoos ${Math.round(c.apparent_temperature)}°C), ${WX[c.weather_code] ?? 'mausam badal raha hai'}, nami ${c.relative_humidity_2m}%, hawa ${Math.round(c.wind_speed_10m)} km/h. ${days}.`;
    } catch { return fail('Mausam'); }
  },
};

export const currency: Tool = {
  name: 'skill_currency', level: 'L0',
  description: 'Live currency conversion, e.g. amount 100 from USD to INR (3-letter codes). Rates are reference rates.',
  schema: { amount: { type: 'number', required: true }, from: { type: 'string', required: true, maxLen: 3 }, to: { type: 'string', required: true, maxLen: 3 } },
  run: async (_e, a) => {
    const f = String(a.from).toUpperCase(), t = String(a.to).toUpperCase(), amt = Number(a.amount);
    if (!/^[A-Z]{3}$/.test(f) || !/^[A-Z]{3}$/.test(t) || !(amt >= 0)) return 'Currency code 3 akshar ka do (USD, INR, EUR...).';
    try {
      const j = await getJson(`https://api.frankfurter.dev/v1/latest?base=${f}&symbols=${t}`); const r = j?.rates?.[t];
      if (typeof r !== 'number') return `${f} -> ${t} ka rate nahi mila.`;
      return `${trim(amt)} ${f} = ${t === 'INR' ? rs(amt * r) : trim(amt * r, 4) + ' ' + t} (1 ${f} = ${trim(r, 4)} ${t}, ${j.date}).`;
    } catch { return fail('Currency rate'); }
  },
};

const COINS: Record<string, string> = { btc: 'bitcoin', bitcoin: 'bitcoin', eth: 'ethereum', ethereum: 'ethereum', sol: 'solana', solana: 'solana', doge: 'dogecoin', dogecoin: 'dogecoin', xrp: 'ripple', bnb: 'binancecoin', usdt: 'tether', ada: 'cardano', matic: 'matic-network' };
export const crypto_: Tool = {
  name: 'skill_crypto', level: 'L0',
  description: 'Live crypto price in INR and USD (bitcoin, ethereum, solana, dogecoin, xrp, bnb...). Information only.',
  schema: { coin: { type: 'string', required: true, maxLen: 20 } },
  run: async (_e, a) => {
    const id = COINS[String(a.coin).toLowerCase().trim()]; if (!id) return 'Ye coin list mein nahi hai (bitcoin, ethereum, solana, dogecoin, xrp, bnb, cardano).';
    try {
      const j = (await getJson(`https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=inr,usd&include_24hr_change=true`))?.[id];
      if (!j) return fail('Crypto price');
      return `${id}: ${rs(j.inr)} (USD ${trim(j.usd, 2)}), 24 ghante mein ${trim(j.inr_24h_change ?? 0, 2)}%. (Sirf jaankari.)`;
    } catch { return fail('Crypto price'); }
  },
};

export const wiki: Tool = {
  name: 'skill_wiki', level: 'L0',
  description: 'Short Wikipedia summary of a topic. lang "hi" or "en" (default en). Text is data from the web.',
  schema: { topic: { type: 'string', required: true, maxLen: 80 }, lang: { type: 'string', maxLen: 2 } },
  run: async (_e, a) => {
    const lang = String(a.lang ?? 'en').toLowerCase() === 'hi' ? 'hi' : 'en';
    try {
      const j = await getJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(String(a.topic).trim().replace(/\s+/g, '_'))}`);
      return j?.extract ? String(j.extract).slice(0, 700) : `'${a.topic}' par jaankari nahi mili.`;
    } catch { return `'${a.topic}' par Wikipedia se jaankari nahi mili.`; }
  },
};

export const translate: Tool = {
  name: 'skill_translate', level: 'L1',
  description: 'Translate a short text (max 300 chars). from and to are 2-letter codes: en, hi, ur, bn, ta, te, mr, gu, pa, fr, de, es, ar, ja...',
  schema: { text: { type: 'string', required: true, maxLen: 300 }, from: { type: 'string', required: true, maxLen: 2 }, to: { type: 'string', required: true, maxLen: 2 } },
  run: async (_e, a) => {
    const f = String(a.from).toLowerCase(), t = String(a.to).toLowerCase();
    if (!/^[a-z]{2}$/.test(f) || !/^[a-z]{2}$/.test(t)) return 'Bhasha ka 2 akshar ka code do (en, hi...).';
    try {
      const j = await getJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(String(a.text))}&langpair=${f}|${t}`);
      const out = j?.responseData?.translatedText; return out ? String(out).slice(0, 600) : fail('Anuvaad');
    } catch { return fail('Anuvaad'); }
  },
};

export const define: Tool = {
  name: 'skill_define', level: 'L0',
  description: 'English dictionary: meaning, part of speech and an example of one English word. Live data.',
  schema: { word: { type: 'string', required: true, maxLen: 40 } },
  run: async (_e, a) => {
    const w = String(a.word).trim().toLowerCase();
    if (!/^[a-z][a-z' -]{0,38}$/.test(w)) return 'Ek English shabd do (jaise "resilient").';
    try {
      const j = await getJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`);
      const m = j?.[0]?.meanings?.slice(0, 2) ?? [];
      if (!m.length) return `'${w}' ka meaning nahi mila.`;
      return m.map((x: any) => { const d = x.definitions?.[0]; return `${w} (${x.partOfSpeech}): ${d?.definition}${d?.example ? ` Jaise: "${d.example}"` : ''}`; }).join('\n').slice(0, 700);
    } catch { return `'${w}' ka meaning abhi nahi mil paya.`; }
  },
};

export const pincode: Tool = {
  name: 'skill_pincode', level: 'L0',
  description: 'India PIN code lookup: give a 6-digit pin to get the post offices, district and state; or give a place name to find its PIN codes. Live data.',
  schema: { query: { type: 'string', required: true, maxLen: 40 } },
  run: async (_e, a) => {
    const q = String(a.query).trim();
    if (!/^[\p{L}0-9 .-]{2,40}$/u.test(q)) return 'Seedha 6 ankon ka PIN ya jagah ka naam do.';
    try {
      const j = (await getJson(`https://api.postalpincode.in/${/^\d{6}$/.test(q) ? 'pincode' : 'postoffice'}/${encodeURIComponent(q)}`))?.[0];
      const po: any[] = j?.PostOffice ?? [];
      if (j?.Status !== 'Success' || !po.length) return `'${q}' ke liye PIN ki jaankari nahi mili.`;
      return po.slice(0, 6).map((p) => `${p.Pincode} ${p.Name}, ${p.District}, ${p.State}`).join('\n');
    } catch { return fail('PIN code'); }
  },
};

export const ifsc: Tool = {
  name: 'skill_ifsc', level: 'L0',
  description: 'Look up a bank branch from its 11-character IFSC code (bank, branch, address, city). Information only.',
  schema: { code: { type: 'string', required: true, maxLen: 11 } },
  run: async (_e, a) => {
    const c = String(a.code).trim().toUpperCase();
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(c)) return 'IFSC 11 akshar ka hota hai (4 akshar, 0, phir 6), jaise SBIN0001234.';
    try {
      const j = await getJson(`https://ifsc.razorpay.com/${c}`);
      if (!j?.BANK) return `${c} nahi mila.`;
      return `${j.BANK}, ${j.BRANCH}, ${j.CITY}, ${j.STATE}. Pata: ${String(j.ADDRESS ?? '').slice(0, 160)}`;
    } catch { return `${c} nahi mila ya service abhi band hai.`; }
  },
};

export const webTools: Tool[] = [weather, currency, crypto_, wiki, translate, define, pincode, ifsc];
