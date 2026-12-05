import type { Env } from '../types.ts';
import { bumpUsage, getUsage } from '../db.ts';
import { redact } from '../security/filter.ts';
import { detectLang, LANG_NAME } from '../lib/lang.ts';
import { isMale, parsePersona } from '../brain/persona.ts';

export const TTS_DAILY_CAP = 300;
/** Warm, natural female prebuilt Gemini voice. Override with the TTS_VOICE var (e.g. Kore, Leda, Zephyr). */
export const TTS_VOICE = 'Aoede';
/** Per-AI voices (v4.7). Friday keeps the voice above (env TTS_VOICE). Jarvis is male (masculine Hindi), Edith is a crisper female voice. Override with TTS_VOICE_JARVIS / TTS_VOICE_EDITH. */
export const PERSONA_VOICES = { jarvis: 'Charon', edith: 'Kore' } as const;
export function voiceFor(env: Env, persona?: unknown): string {
  const p = parsePersona(persona);
  if (p === 'jarvis') return env.TTS_VOICE_JARVIS || PERSONA_VOICES.jarvis;
  if (p === 'edith') return env.TTS_VOICE_EDITH || PERSONA_VOICES.edith;
  return env.TTS_VOICE || TTS_VOICE;
}
/** Newest first. Same request format for all. */
export const TTS_MODELS = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];

/** Text a voice should actually say: no markdown, emojis, tool names or URLs. */
export function cleanForSpeech(t: string): string {
  return t
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/[*_`#>~|]+/g, ' ')
    .replace(/\p{Extended_Pictographic}|[️‍]/gu, ' ')
    .replace(/\b[a-z]+(?:_[a-z0-9]+)+\b/g, (m) => m.replace(/_/g, ' '))
    .replace(/(\d)\s*°C/g, '$1 degree celsius')
    .replace(/\s+/g, ' ').trim().slice(0, 900);
}

/** Natural female neural voice via Gemini TTS. Returns base64 16-bit mono PCM (24 kHz), or null so the phone/browser uses its own voice. */
export async function synthesize(env: Env, text: string, persona?: unknown): Promise<{ pcm: string; rate: number } | null> {
  if (!env.GEMINI_API_KEY) return null;
  const clean = cleanForSpeech(redact(text));
  if (!clean) return null;
  if ((await getUsage(env, 'tts')) >= TTS_DAILY_CAP) return null;
  await bumpUsage(env, 'tts');
  // Google retires preview model names (2.5 models are being routed away from Dec 2026), so try the chosen one, then the others.
  const models = [...new Set([env.MODEL_TTS || TTS_MODELS[0], ...TTS_MODELS])];
  const det = detectLang(clean);
  const hindi = det.lang === 'hi' || (/[\u0900-\u097F]/.test(clean) && det.lang !== 'mr' && det.lang !== 'bho' && det.lang !== 'ne');
  // a regional language written in its own script gets a style line in that language, so the voice does not read it with a Hindi accent
  const regional = !det.roman && !hindi && det.lang !== 'en' && det.lang !== 'hinglish' ? LANG_NAME[det.lang] : null;
  const who = isMale(parsePersona(persona)) ? 'young Indian man' : 'young Indian woman';
  const style = hindi
    ? `Speak in clear, natural, expressive Hindi like a friendly ${who}, relaxed pace, correct Hindi pronunciation, small natural pauses`
    : regional
      ? `Speak in clear, natural ${regional} like a friendly ${who}, relaxed pace, correct local pronunciation, small natural pauses`
      : `Speak warmly and naturally like a friendly ${who}, relaxed pace`;
  const body = JSON.stringify({
    contents: [{ parts: [{ text: `${style}: ${clean}` }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceFor(env, persona) } } } },
  });
  for (const model of models) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        signal: AbortSignal.timeout(12_000), body,
      });
      if (!res.ok) { console.error('tts failed', model, res.status); continue; }
      const j = (await res.json()) as any;
      const part = (j?.candidates?.[0]?.content?.parts ?? []).find((p: any) => p?.inlineData?.data);
      const data: string | undefined = part?.inlineData?.data;
      if (!data) continue;
      const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType ?? '')?.[1]) || 24000;
      return { pcm: data, rate };
    } catch (e) { console.error('tts error', model, String(e).slice(0, 120)); }
  }
  return null;
}
