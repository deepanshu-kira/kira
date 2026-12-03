import type { Env } from '../types.ts';
import { audit, isStopped } from '../db.ts';
import { redact } from '../security/filter.ts';
import { formatISTShort } from '../lib/time.ts';
import { proactive } from '../friday/notify.ts';

const clean = (s: unknown, max: number) => redact(String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max));
// The message body keeps its line breaks (Stockky sends one stock per line); every other control character is still removed.
export const cleanLines = (s: unknown, max: number) => redact(String(s ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').slice(0, max));

/**
 * Signed Stockky push -> Telegram, through a fixed template. No AI call, and the text is shown as data only.
 * Expected body: {"type":"alert|signal|info","symbol":"RELIANCE","title":"...","message":"...","as_of":"ISO"}
 */
export async function handleStockHook(env: Env, rawBody: string): Promise<void> {
  if (await isStopped(env)) { await audit(env, 'stock_hook', 'L0', 'suppressed-by-stop'); return; }
  let e: any;
  try { e = JSON.parse(rawBody); } catch { await audit(env, 'stock_hook', 'L0', 'bad-json'); return; }
  const asOf = Date.parse(e?.as_of ?? '');
  const text = [
    `Stockky ${clean(e?.type || 'alert', 12)}${e?.symbol ? ` | ${clean(e.symbol, 20)}` : ''}`,
    clean(e?.title, 120), cleanLines(e?.message, 3000),
    Number.isFinite(asOf) ? `as_of: ${formatISTShort(asOf)}` : 'as_of: pata nahi',
  ].filter(Boolean).join('\n');
  await audit(env, 'stock_hook', 'L0', 'delivered', clean(e?.symbol, 20));
  await proactive(env, 'stockky', text, 'silent'); // never held; just no sound in quiet hours
}
