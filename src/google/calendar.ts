import type { Env } from '../types.ts';
import { gget } from './client.ts';
import { formatISTShort } from '../lib/time.ts';

export async function eventLines(env: Env, fromMs: number, toMs: number): Promise<string[]> {
  const p = new URLSearchParams({
    timeMin: new Date(fromMs).toISOString(), timeMax: new Date(toMs).toISOString(),
    singleEvents: 'true', orderBy: 'startTime', maxResults: '25',
  });
  const data = await gget(env, `https://www.googleapis.com/calendar/v3/calendars/primary/events?${p}`);
  return (data.items ?? []).map((e: any) => {
    const when = e.start?.dateTime ? formatISTShort(Date.parse(e.start.dateTime)) : `${e.start?.date ?? '?'} (poora din)`;
    return `${when} - ${e.summary ?? '(no title)'}${e.location ? ` @ ${e.location}` : ''}`;
  });
}
