import type { Hono } from 'hono';
import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';

// Voice settings for the Instagram reels and the YouTube Shorts. Only what Boss SAVED is stored; with nothing saved the GitHub pipelines behave exactly as before.
export const VOICES = ['Puck', 'Charon', 'Achird', 'Kore', 'Sulafat', 'Aoede'] as const;
export type VoiceKind = 'reel' | 'short';
export const isVoiceKind = (k: unknown): k is VoiceKind => k === 'reel' || k === 'short';

type Range = { min: number; max: number };
export const VOICE_RANGES: Record<VoiceKind, Record<string, Range>> = {
  reel: { speed: { min: 1, max: 1.15 }, pitch: { min: -3, max: 1 }, pause: { min: 0.1, max: 0.45 } },
  short: { speed: { min: 1, max: 1.2 }, story_speed: { min: 1, max: 1.2 }, pitch: { min: -3, max: 1 }, pause: { min: 0.1, max: 0.45 } },
};
export const VOICE_DEFAULTS: Record<VoiceKind, Record<string, string | number>> = {
  reel: { voice: 'Puck', speed: 1.05, pitch: -1, pause: 0.2 },
  short: { voice: 'Puck', story_voice: 'Charon', speed: 1.1, story_speed: 1.06, pitch: 0, pause: 0.3 },
};

/** Keeps only known keys with safe values. */
export function cleanVoice(kind: VoiceKind, input: unknown): Record<string, string | number> {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Record<string, string | number> = {};
  for (const key of Object.keys(VOICE_DEFAULTS[kind])) {
    const v = src[key], r = VOICE_RANGES[kind][key];
    if (r) { if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.round(Math.min(r.max, Math.max(r.min, v)) * 100) / 100; }
    else if (typeof v === 'string' && (VOICES as readonly string[]).includes(v)) out[key] = v;
  }
  return out;
}

export async function savedVoice(env: Env, kind: VoiceKind): Promise<Record<string, string | number>> {
  try { return cleanVoice(kind, JSON.parse((await getSetting(env, `voice_${kind}`)) || '{}')); } catch { return {}; }
}

export function mountVoice(app: Hono<{ Bindings: Env; Variables: { dev: string } }>): void {
  const view = async (env: Env, kind: VoiceKind) => {
    const saved = await savedVoice(env, kind);
    return { values: { ...VOICE_DEFAULTS[kind], ...saved }, defaults: VOICE_DEFAULTS[kind], ranges: VOICE_RANGES[kind], voices: VOICES, custom: Object.keys(saved).length > 0 };
  };
  app.get('/voice', async (c) => {
    const k = c.req.query('for');
    return isVoiceKind(k) ? c.json(await view(c.env, k)) : c.json({ error: 'for = reel ya short' }, 400);
  });
  app.post('/voice', async (c) => {
    const b: any = (await c.req.json().catch(() => null)) ?? {};
    if (!isVoiceKind(b.for)) return c.json({ error: 'for = reel ya short' }, 400);
    await setSetting(c.env, `voice_${b.for}`, JSON.stringify(b.reset === true ? {} : cleanVoice(b.for, b.values)));
    return c.json(await view(c.env, b.for));
  });
}
