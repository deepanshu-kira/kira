import type { Env } from '../types.ts';
import { bumpUsage, getUsage } from '../db.ts';
import { redact } from '../security/filter.ts';
import { ToolRefusal } from '../tools/errors.ts';

// v5.5 AI pictures for the YouTube tab (thumbnail backgrounds and one picture per scene of the AI video).
// Uses Gemini's image models with the same GEMINI_API_KEY. Image output can need a paid Gemini plan: when Google refuses, Boss gets a clear message and the tab keeps working with plain slides.
// The picture is made only when Boss presses a button; nothing is posted anywhere from here.

export const IMAGE_MODELS = ['gemini-3.1-flash-image', 'gemini-2.5-flash-image'];
export const IMAGE_DAILY_CAP = 60;
export type Aspect = '16:9' | '9:16' | '1:1';
export const MAX_IMAGE_B64 = 4_500_000; // about 3.3 MB of picture

export function imageModels(env: Env): string[] {
  const v = String((env as any).MODEL_IMAGE ?? '').trim().replace(/^models\//, '');
  return [...new Set([...(v ? [v] : []), ...IMAGE_MODELS])];
}

/** The prompt is Boss's own text or the AI's scene idea: cleaned, clipped, and wrapped in safety rules (no text in the picture, no real people, no brands). */
export function imagePrompt(raw: string, aspect: Aspect, kind: 'thumb' | 'scene'): string {
  const clean = redact(String(raw ?? '')).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
  const shape = aspect === '9:16' ? 'vertical 9:16 frame' : aspect === '1:1' ? 'square frame' : 'wide 16:9 frame';
  const look = kind === 'thumb'
    ? 'YouTube thumbnail background: one clear bold subject, extreme contrast, saturated cinematic colours, dramatic rim lighting, shallow depth of field, empty space on the left third for big text'
    : 'cinematic still for a narrated video: one clear subject, rich colours, soft cinematic lighting, high detail';
  return `${look}. ${shape}. Scene: ${clean}. Hard rules: absolutely NO text, letters, numbers, captions, logos or watermarks anywhere in the picture; no real or famous people, no copyrighted characters or brands; no violence, nudity or gore.`;
}

function pick(j: any): { mime: string; data: string } | null {
  for (const c of j?.candidates ?? []) for (const p of c?.content?.parts ?? []) {
    const d = p?.inlineData ?? p?.inline_data;
    if (d?.data && typeof d.data === 'string') return { mime: String(d.mimeType ?? d.mime_type ?? 'image/png'), data: d.data };
  }
  return null;
}

export async function generateImage(env: Env, raw: string, aspect: Aspect = '16:9', kind: 'thumb' | 'scene' = 'scene'): Promise<{ mime: string; data: string; model: string }> {
  if (!env.GEMINI_API_KEY) throw new ToolRefusal('Gemini key set nahi hai, AI picture nahi ban sakti.');
  if (String(raw ?? '').trim().length < 3) throw new ToolRefusal('Picture ka idea likho.');
  if ((await getUsage(env, 'yt_ai_image')) >= IMAGE_DAILY_CAP) throw new ToolRefusal(`Aaj ki AI picture limit (${IMAGE_DAILY_CAP}) poori ho gayi. Kal phir try karo.`);
  const prompt = imagePrompt(raw, aspect, kind);
  let last = 0, why = '';
  for (const model of imageModels(env)) {
    for (const withConfig of [true, false]) { // some models do not take imageConfig: the second try puts the shape in the prompt only
      let res: Response;
      try {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['IMAGE'], ...(withConfig ? { imageConfig: { aspectRatio: aspect } } : {}) } }),
          signal: AbortSignal.timeout(40_000),
        });
      } catch (e) { throw new ToolRefusal('Picture banate waqt network ya time-out ka masla aaya. Dobara try karo.'); }
      const text = await res.text().catch(() => '');
      let j: any = {}; try { j = JSON.parse(text); } catch { /* not JSON */ }
      const img = res.ok ? pick(j) : null;
      if (img && img.data.length <= MAX_IMAGE_B64) { await bumpUsage(env, 'yt_ai_image'); return { ...img, model }; }
      console.error('yt image failed', model, withConfig, res.status, text.slice(0, 250).replace(/AIza[\w-]{20,}/g, '[key]'));
      last = res.status; why = typeof j?.error?.status === 'string' ? j.error.status : (res.ok ? (j?.promptFeedback?.blockReason ? 'BLOCKED' : 'NO_IMAGE') : '');
      if (res.status === 400 && withConfig) continue; // retry without imageConfig
      if (res.status === 404) break; // model gone: next model
      if (res.ok) break; // blocked / no picture: next model might do it
      if (res.status !== 400) throw new ToolRefusal(res.status === 429 ? 'Google ki limit lagi hai, thodi der baad AI picture try karo.' : res.status === 403 || res.status === 401 ? 'AI picture ke liye Gemini key ya plan allow nahi kar raha (image models paid plan par chalte hain).' : `AI picture nahi bani (Google ${res.status}${why ? ' ' + why : ''}).`);
      break;
    }
  }
  throw new ToolRefusal(why === 'BLOCKED' ? 'Google ne ye picture banane se mana kiya. Idea thoda badal ke likho.' : `AI picture nahi bani (Google ${last || 'koi picture nahi'}${why ? ' ' + why : ''}). MODEL_IMAGE ko wrangler.jsonc mein check karo.`);
}
