// Server-sent events for POST /app/chat/stream: one place decides which event name a turn event gets, so it can be tested without the web framework.
import type { TurnEvent } from '../tools/exec.ts';

/** status = progress (thinking / running a tool / double-checking), delta = next piece of the answer, reset = forget the pieces so far. */
export function turnEventToSse(e: TurnEvent): [string, Record<string, unknown>] {
  if (e.type === 'delta') return ['delta', { t: e.text }];
  if (e.type === 'reset') return ['reset', {}];
  return ['status', e];
}
