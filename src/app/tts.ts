import type { Env } from '../types.ts';
import { bumpUsage, getUsage } from '../db.ts';
import { redact } from '../security/filter.ts';

export const TTS_DAILY_CAP = 300;
/** Warm, natural female prebuilt Gemini voice. Override with the TTS_VOICE var (e.g. Kore, Leda, Zephyr). */
export const TTS_VOICE = 'Aoede';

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
export async function synthesize(env: Env, text: string): Promise<{ pcm: string; rate: number } | null> {
  if (!env.GEMINI_API_KEY) return null;
  const clean = cleanForSpeech(redact(text));
  if (!clean) return null;
  if ((await getUsage(env, 'tts')) >= TTS_DAILY_CAP) return null;
  await bumpUsage(env, 'tts');
  const model = env.MODEL_TTS || 'gemini-2.5-flash-preview-tts';
  const hindi = /[ऀ-ॿ]/.test(clean);
  const style = hindi
    ? 'Speak in clear, natural, expressive Hindi like a friendly young Indian woman, relaxed pace, correct Hindi pronunciation, small natural pauses'
    : 'Speak warmly and naturally like a friendly young Indian woman, relaxed pace';
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${style}: ${clean}` }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: env.TTS_VOICE || TTS_VOICE } } } },
      }),
    });
    if (!res.ok) { console.error('tts failed', res.status); return null; }
    const j = (await res.json()) as any;
    const part = (j?.candidates?.[0]?.content?.parts ?? []).find((p: any) => p?.inlineData?.data);
    const data: string | undefined = part?.inlineData?.data;
    if (!data) return null;
    const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType ?? '')?.[1]) || 24000;
    return { pcm: data, rate };
  } catch (e) { console.error('tts error', String(e).slice(0, 120)); return null; }
}
