import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';

// Boss's last known phone location. The app sends it (when Boss opens the app and with every chat); it is stored in D1 settings only
// and is never part of a backup (see SETTING_OK in src/app/backup.ts).
export interface Loc { lat: number; lon: number; acc?: number; ts: number; place?: string }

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
