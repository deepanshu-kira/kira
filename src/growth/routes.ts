import type { Hono } from 'hono';
import type { Env } from '../types.ts';
import { setSetting } from '../db.ts';
import { autoOn, changes, history, report, runGrowth, telegramState, undo } from './run.ts';

type App = Hono<{ Bindings: Env; Variables: { dev: string } }>;
const LOCKED = 'Phone lock hai. Unlock karke dobara try karo.';

export function mountGrowth(app: App): void {
  const view = async (env: Env) => ({ report: await report(env), log: await changes(env), auto: await autoOn(env), history: await history(env), telegram: await telegramState(env) });
  app.get('/growth', async (c) => c.json(await view(c.env)));
  app.post('/growth/:act', async (c) => {
    const b: any = (await c.req.json().catch(() => null)) ?? {};
    if (b.locked) return c.json({ error: LOCKED }, 403);
    const act = c.req.param('act');
    if (act === 'run') await runGrowth(c.env);
    else if (act === 'auto') await setSetting(c.env, 'growth_auto', b.on === false ? 'off' : 'on');
    else if (act === 'undo') { if (!(await undo(c.env, Number(b.at), String(b.key)))) return c.json({ error: 'Wapas nahi ho saka (setting baad mein badli gayi hai).' }, 409); }
    else return c.json({ error: 'not found' }, 404);
    return c.json(await view(c.env));
  });
}
