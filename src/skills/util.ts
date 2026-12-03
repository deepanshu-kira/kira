/** Small helpers shared by skills. Not a skill itself (no "skill_" tool here). */

/** 1234567.5 -> "12,34,567.5" (Indian digit grouping). */
export function indian(n: number, maxDecimals = 2): string {
  if (!Number.isFinite(n)) return String(n);
  const [intPart, frac = ''] = Math.abs(n).toFixed(maxDecimals).split('.');
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
  const f = frac.replace(/0+$/, '');
  const zero = Number(intPart) === 0 && !f;
  return (n < 0 && !zero ? '-' : '') + grouped + (f ? '.' + f : '');
}
export const rs = (n: number): string => `Rs ${indian(n, 2)}`;
export function trim(n: number, d = 6): string {
  if (!Number.isFinite(n)) return String(n);
  return String(Number(n.toFixed(d)));
}
/** Uniform random integer in [0, n) without modulo bias. */
export function randInt(n: number): number {
  if (n <= 1) return 0;
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % n;
}
export const numArg = (v: unknown, dflt: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : dflt);

/** GET json from a fixed public host with a hard timeout (used only by read-only skills). */
export async function getJson(url: string, ms = 8000): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
