import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';

// Boss's last known phone location. The app sends it (when Boss opens the app and with every chat); it is stored in D1 settings only
// and is never part of a backup (see SETTING_OK in src/app/backup.ts).
export interface Loc { lat: number; lon: number; acc?: number; ts: number; place?: string; tried?: number }

export async function getLocation(env: Env): Promise<Loc | null> {
  try {
    const raw = await getSetting(env, 'loc');
    if (!raw) return null;
    const j = JSON.parse(raw);
    return Number.isFinite(j.lat) && Number.isFinite(j.lon) ? (j as Loc) : null;
  } catch { return null; }
}

const rad = (d: number) => (d * Math.PI) / 180;
export function metersBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

async function reverse(lat: number, lon: number): Promise<string | undefined> {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&accept-language=en&lat=${lat}&lon=${lon}`, {
      headers: { 'user-agent': 'KIRA-personal-assistant/1.0' }, signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return undefined;
    const a = ((await r.json()) as any)?.address ?? {};
    const parts = [a.neighbourhood || a.suburb || a.road, a.city || a.town || a.village || a.county, a.state].filter(Boolean);
    return parts.length ? parts.join(', ') : undefined;
  } catch { return undefined; }
}

/** Validates and stores a fix. The place name is looked up again only when Boss moved more than 300 m. */
export async function saveLocation(env: Env, lat: unknown, lon: unknown, acc?: unknown): Promise<Loc | null> {
  const la = Number(lat), lo = Number(lon);
  if (lat == null || lon == null || lat === '' || lon === '' || !Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180 || (la === 0 && lo === 0)) return null;
  const prev = await getLocation(env);
  let place = prev && metersBetween(prev, { lat: la, lon: lo }) < 300 ? prev.place : undefined;
  if (!place) place = await reverse(la, lo);
  const loc: Loc = { lat: +la.toFixed(5), lon: +lo.toFixed(5), acc: acc != null && Number.isFinite(Number(acc)) ? Math.round(Number(acc)) : undefined, ts: Date.now(), place };
  await setSetting(env, 'loc', JSON.stringify(loc));
  return loc;
}

// ---- v5.4.3: the chat path. The phone sends its position with EVERY message. saveLocation() above may wait up to 4 seconds for the place-name web lookup,
// and when that lookup failed once it tried again for every later message, so every answer could start late. Here the position is saved at once
// (no web request) and the place name is looked up after the answer is on its way.
const PLACE_RETRY_MS = 10 * 60_000; // a failed place lookup is not repeated for every message
const FRESH_MS = 60_000;            // the same spot, saved less than a minute ago: nothing to write

function validFix(lat: unknown, lon: unknown): [number, number] | null {
  const la = Number(lat), lo = Number(lon);
  if (lat == null || lon == null || lat === '' || lon === '' || !Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180 || (la === 0 && lo === 0)) return null;
  return [la, lo];
}

/** Stores a fix without any web request. The place name is kept while Boss stays within 300 m, otherwise it is empty until fillPlace() adds it. */
export async function saveLocationQuick(env: Env, lat: unknown, lon: unknown, acc?: unknown): Promise<Loc | null> {
  const fix = validFix(lat, lon);
  if (!fix) return null;
  const [la, lo] = fix;
  const prev = await getLocation(env);
  const near = !!prev && metersBetween(prev, { lat: la, lon: lo }) < 300;
  if (prev && near && Date.now() - prev.ts < FRESH_MS) return prev; // message after message from the same spot: no write needed
  const loc: Loc = { lat: +la.toFixed(5), lon: +lo.toFixed(5), acc: acc != null && Number.isFinite(Number(acc)) ? Math.round(Number(acc)) : undefined, ts: Date.now() };
  if (near && prev) { if (prev.place) loc.place = prev.place; else if (prev.tried) loc.tried = prev.tried; }
  await setSetting(env, 'loc', JSON.stringify(loc));
  return loc;
}

/** Looks the place name up for a stored fix and saves it. Skips when the name is known or a lookup failed in the last 10 minutes. A newer fix is never overwritten. */
export async function fillPlace(env: Env, loc: Loc): Promise<void> {
  if (loc.place || (loc.tried && Date.now() - loc.tried < PLACE_RETRY_MS)) return;
  const place = await reverse(loc.lat, loc.lon);
  const cur = await getLocation(env);
  if (!cur || cur.ts !== loc.ts) return; // Boss sent a newer fix meanwhile: that one is looked up on its own
  const { tried: _old, ...rest } = cur;
  await setSetting(env, 'loc', JSON.stringify(place ? { ...rest, place } : { ...rest, tried: Date.now() }));
}

/** For the chat routes: save the fix at once, hand the place-name lookup to `later` (Workers waitUntil). */
export async function savePhoneFix(env: Env, lat: unknown, lon: unknown, acc: unknown, later: (p: Promise<unknown>) => void): Promise<Loc | null> {
  const loc = await saveLocationQuick(env, lat, lon, acc);
  if (loc && !loc.place) later(fillPlace(env, loc).catch(() => undefined));
  return loc;
}

export function ageText(ts: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - ts) / 60_000));
  if (m < 2) return 'abhi';
  if (m < 90) return `${m} minute pehle`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} ghante pehle` : `${Math.round(h / 24)} din pehle`;
}

/** One line for the model and for Boss. Place name only, no coordinates, unless asked. */
export async function locationLine(env: Env, withCoords = false): Promise<string | null> {
  const l = await getLocation(env);
  if (!l) return null;
  return `${l.place ?? 'naam nahi mila'}${withCoords ? ` (${l.lat}, ${l.lon})` : ''}, ${ageText(l.ts)} ki location`;
}
