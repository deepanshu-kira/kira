import type { Tool } from '../tools/registry.ts';
import { trim } from './util.ts';

const GROUPS: Record<string, Record<string, number>> = {
  length: { mm: 0.001, cm: 0.01, m: 1, km: 1000, inch: 0.0254, ft: 0.3048, yard: 0.9144, mile: 1609.344 },
  mass: { mg: 1e-6, g: 0.001, kg: 1, quintal: 100, tonne: 1000, lb: 0.45359237, oz: 0.028349523125, tola: 0.01166 },
  volume: { ml: 0.001, l: 1, gallon: 3.785411784, cup: 0.2365882365, tbsp: 0.01478676, tsp: 0.00492892 },
  speed: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, knot: 0.514444 },
  area: { sqm: 1, sqft: 0.09290304, sqyd: 0.83612736, acre: 4046.8564224, hectare: 10000, sqkm: 1e6, bigha: 2529.29 },
  data: { byte: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 },
  time: { sec: 1 / 60, min: 1, hour: 60, day: 1440, week: 10080 },
};
const ALIAS: Record<string, string> = {
  millimeter: 'mm', centimeter: 'cm', meter: 'm', metre: 'm', meters: 'm', kilometer: 'km', kilometre: 'km', kms: 'km', inches: 'inch', in: 'inch', feet: 'ft', foot: 'ft', yards: 'yard', yd: 'yard', miles: 'mile', mi: 'mile',
  gram: 'g', grams: 'g', gm: 'g', milligram: 'mg', kilogram: 'kg', kilo: 'kg', kgs: 'kg', quintals: 'quintal', ton: 'tonne', tons: 'tonne', tonnes: 'tonne', pound: 'lb', pounds: 'lb', lbs: 'lb', ounce: 'oz', ounces: 'oz',
  litre: 'l', liter: 'l', litres: 'l', liters: 'l', ltr: 'l', millilitre: 'ml', gallons: 'gallon', gal: 'gallon', cups: 'cup',
  kmh: 'km/h', kph: 'km/h', kmph: 'km/h', mps: 'm/s', knots: 'knot', sqmeter: 'sqm', 'sq.m': 'sqm', 'sq ft': 'sqft', 'sq.ft': 'sqft', sqfeet: 'sqft', gaj: 'sqyd', acres: 'acre', hectares: 'hectare', ha: 'hectare', bighas: 'bigha',
  b: 'byte', bytes: 'byte', kilobyte: 'kb', megabyte: 'mb', gigabyte: 'gb', terabyte: 'tb',
  seconds: 'sec', second: 'sec', minute: 'min', minutes: 'min', mins: 'min', hours: 'hour', hr: 'hour', hrs: 'hour', days: 'day', weeks: 'week',
};
const TEMP = new Set(['c', 'f', 'k', 'celsius', 'fahrenheit', 'kelvin']);
const norm = (u: string) => { const x = u.trim().toLowerCase(); return ALIAS[x] ?? x; };
const tkey = (u: string) => ({ celsius: 'c', fahrenheit: 'f', kelvin: 'k' } as Record<string, string>)[u.toLowerCase()] ?? u.toLowerCase();

export const unitConvert: Tool = {
  name: 'skill_unit_convert', level: 'L0',
  description: 'Convert units: length, kg/lb/tola, litres, km/h, sqft/acre/bigha/gaj, KB/MB/GB, time, and temperature (C/F/K).',
  schema: { value: { type: 'number', required: true }, from: { type: 'string', required: true, maxLen: 20 }, to: { type: 'string', required: true, maxLen: 20 } },
  run: async (_e, a) => {
    const v = Number(a.value), f = String(a.from), t = String(a.to);
    if (TEMP.has(f.toLowerCase()) && TEMP.has(t.toLowerCase())) {
      const ff = tkey(f), tt = tkey(t);
      const c = ff === 'c' ? v : ff === 'f' ? (v - 32) * 5 / 9 : v - 273.15;
      const out = tt === 'c' ? c : tt === 'f' ? c * 9 / 5 + 32 : c + 273.15;
      return `${trim(v)} ${f} = ${trim(out, 2)} ${t}`;
    }
    const nf = norm(f), nt = norm(t);
    for (const g of Object.values(GROUPS)) if (g[nf] !== undefined && g[nt] !== undefined) return `${trim(v)} ${nf} = ${trim(v * g[nf] / g[nt], 6)} ${nt}`;
    return `Ye units convert nahi ho sakte (${f} -> ${t}).`;
  },
};
