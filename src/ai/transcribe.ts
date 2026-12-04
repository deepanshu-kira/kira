import type { Env } from '../types.ts';
import { bumpUsage, getUsage } from '../db.ts';
import { AIUnavailable } from './provider.ts';
import { ToolRefusal } from '../tools/errors.ts';

export const MAX_VOICE_BYTES = 3_000_000, MAX_VOICE_SEC = 150;

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Turns a short voice message (Telegram voice note) into text with Gemini. Returns '' if nothing was said. Costs one Gemini call from the daily cap. */
export async function transcribe(env: Env, o: { mime: string; b64: string }): Promise<string> {
  if (!/^audio\//.test(o.mime)) throw new ToolRefusal('Ye awaaz ki file nahi lag rahi.');
  if (!env.GEMINI_API_KEY || (await getUsage(env, 'gemini')) >= Number(env.AI_DAILY_CAP || 800)) throw new AIUnavailable('no gemini');
  const errors: string[] = [];
  for (const model of [env.MODEL_FAST, env.MODEL_REASON]) {
    try {
      await bumpUsage(env, 'gemini');
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [
            { inlineData: { mimeType: o.mime, data: o.b64 } },
            { text: 'Transcribe this voice message exactly as spoken. The speaker uses Hindi, English or Hinglish. Write Hindi words in Roman letters (Hinglish) the way people text, keep English words as they are. Output ONLY the words spoken, nothing else. If there is no speech, output nothing.' },
          ] }],
          generationConfig: { temperature: 0, maxOutputTokens: 600 },
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) { errors.push(`${model}: ${res.status}`); continue; }
      const data = (await res.json()) as any;
      return (data?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? '').join('').trim().slice(0, 1500);
    } catch (e) { errors.push(`${model}: ${String(e).slice(0, 80)}`); }
  }
  console.error('transcribe unavailable', errors.join(' | '));
  throw new AIUnavailable(errors.join(' | '));
}
