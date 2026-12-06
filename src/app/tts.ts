import type { Env } from '../types.ts';
import { addUsage, bumpUsage, getUsage } from '../db.ts';
import { istDateKey } from '../lib/time.ts';
import { redact } from '../security/filter.ts';
import { detectLang, LANG_NAME } from '../lib/lang.ts';
import { isMale, parsePersona } from '../brain/persona.ts';
import { isEdgeVoice, synthEdge } from './edge.ts';

export const TTS_DAILY_CAP = 300;
/** v5.8.1: set TTS_DAILY_CAP (a number) in wrangler.jsonc vars to raise or lower the daily limit of server voices. */
export function ttsCap(env: Env): number { const n = Number(env.TTS_DAILY_CAP); return Number.isFinite(n) && n > 0 ? Math.floor(n) : TTS_DAILY_CAP; }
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
/** Gemini 3.8 TTS. Flash = best naturalness, Flash-Lite = faster/cheaper, tried when Flash fails or is busy. The 3.1 preview and 2.5 TTS models are retired. */
export const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];
export const TTS_DEAD_MODELS = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];
/** An old MODEL_TTS var that names a retired model is ignored. */
export function ttsModels(env: Env): string[] {
  const v = String(env.MODEL_TTS ?? '').trim().replace(/^models\//, '');
  return [...new Set([...(v && !TTS_DEAD_MODELS.includes(v) ? [v] : []), ...TTS_MODELS])];
}


/**
 * v5.9: every server voice Boss can pick in the app (separately for Hindi and for English).
 * The same 30 voice names exist in two engines: Gemini TTS (GEMINI_API_KEY) and Google Cloud Chirp 3 HD (GOOGLE_TTS_KEY).
 * [name, gender (f/m), how it sounds]. The app has the same list; the server only accepts names from here.
 */
export const VOICE_CATALOG: ReadonlyArray<readonly [string, 'f' | 'm', string]> = [
  ['Aoede', 'f', 'halki, khuli'], ['Kore', 'f', 'pakki, saaf'], ['Leda', 'f', 'jawaan'], ['Zephyr', 'f', 'chamakdaar'],
  ['Sulafat', 'f', 'garam, apnapan'], ['Vindemiatrix', 'f', 'narm'], ['Achernar', 'f', 'komal'], ['Callirrhoe', 'f', 'aaraam wali'],
  ['Autonoe', 'f', 'tez, roshan'], ['Despina', 'f', 'smooth'], ['Erinome', 'f', 'saaf'], ['Laomedeia', 'f', 'khush'],
  ['Gacrux', 'f', 'paripakv'], ['Pulcherrima', 'f', 'seedhi'],
  ['Charon', 'm', 'jaankaar'], ['Puck', 'm', 'khush'], ['Fenrir', 'm', 'josheela'], ['Orus', 'm', 'pakki'],
  ['Algieba', 'm', 'smooth'], ['Umbriel', 'm', 'aaraam wali'], ['Iapetus', 'm', 'saaf'], ['Enceladus', 'm', 'saans wali'],
  ['Alnilam', 'm', 'pakki'], ['Schedar', 'm', 'barabar'], ['Achird', 'm', 'dostana'], ['Algenib', 'm', 'bhaari'],
  ['Rasalgethi', 'm', 'jaankaar'], ['Sadachbia', 'm', 'zindadil'], ['Sadaltager', 'm', 'samajhdaar'], ['Zubenelgenubi', 'm', 'casual'],
];
export type Engine = 'gemini' | 'chirp' | 'edge';
export type Pick = { engine: Engine; voice: string; lang: 'hi' | 'en' };
/** Free part of Chirp 3 HD is 1 million characters a month; stay clearly under it unless CHIRP_MONTHLY_CAP says otherwise. */
export const CHIRP_MONTHLY_CAP = 900_000;
export function chirpCap(env: Env): number { const n = Number(env.CHIRP_MONTHLY_CAP); return Number.isFinite(n) && n > 0 ? Math.floor(n) : CHIRP_MONTHLY_CAP; }
/** A request from the app that names an engine + voice. Anything not in the catalog is ignored (null = the usual voice). v5.13: engine "edge" takes an Edge voice name (hi-IN-SwaraNeural ...). */
export function parsePick(engine: unknown, voice: unknown, lang: unknown, text: string): Pick | null {
  const e = String(engine ?? ''), v = String(voice ?? '');
  const l = lang === 'hi' || lang === 'en' ? lang : /[\u0900-\u097F]/.test(text) ? 'hi' : 'en';
  if (e === 'edge') return isEdgeVoice(v) ? { engine: 'edge', voice: v, lang: l } : null;
  if ((e !== 'gemini' && e !== 'chirp') || !VOICE_CATALOG.some((x) => x[0] === v)) return null;
  return { engine: e, voice: v, lang: l };
}
const monthKey = () => istDateKey().slice(0, 7);
export async function chirpUsed(env: Env): Promise<number> {
  const r = await env.DB.prepare("SELECT COALESCE(SUM(calls),0) AS n FROM ai_usage WHERE provider='tts_chirp' AND day LIKE ?")
    .bind(monthKey() + '%').first<{ n: number }>();
  return r?.n ?? 0;
}
/** What the app may offer: which engines have a key, and how much of the free Chirp month is left. */
export async function voiceStatus(env: Env): Promise<{ gemini: boolean; chirp: boolean; chirp_left: number; edge: boolean }> {
  const used = env.GOOGLE_TTS_KEY ? await chirpUsed(env) : 0;
  return { gemini: !!env.GEMINI_API_KEY, chirp: !!env.GOOGLE_TTS_KEY, chirp_left: Math.max(0, chirpCap(env) - used), edge: true }; // Edge needs no key
}

/** Google Cloud Text-to-Speech, Chirp 3 HD voice (hi-IN / en-IN). Returns 16-bit mono PCM, or null. */
async function synthChirp(env: Env, clean: string, p: Pick): Promise<{ pcm: string; rate: number } | null> {
  if (!env.GOOGLE_TTS_KEY) return null;
  const used = await chirpUsed(env);
  if (used + clean.length > chirpCap(env)) return null; // free month used up: no charge, the caller falls back
  const code = p.lang === 'hi' ? 'hi-IN' : 'en-IN';
  try {
    const res = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
      method: 'POST', signal: AbortSignal.timeout(15_000),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GOOGLE_TTS_KEY },
      body: JSON.stringify({ input: { text: clean }, voice: { languageCode: code, name: `${code}-Chirp3-HD-${p.voice}` }, audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: 24000 } }),
    });
    if (!res.ok) { console.error('chirp failed', res.status); return null; }
    const j: any = await res.json().catch(() => null);
    if (typeof j?.audioContent !== 'string' || !j.audioContent) return null;
    const w = stripWav(j.audioContent);
    await addUsage(env, 'tts_chirp', clean.length); // counted in characters, per month
    return { pcm: w.pcm, rate: w.rate || 24000 };
  } catch (e) { console.error('chirp error', String(e).slice(0, 120)); return null; }
}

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

/** WAV (RIFF) -> bare 16-bit PCM + its sample rate. 3.8 TTS answers with WAV unless raw L16 is asked for; the phone plays bare PCM. Other data passes through. */
export function stripWav(b64: string): { pcm: string; rate: number | null } {
  let bin: string;
  try { bin = atob(b64); } catch { return { pcm: b64, rate: null }; }
  if (bin.slice(0, 4) !== 'RIFF' || bin.slice(8, 12) !== 'WAVE') return { pcm: b64, rate: null };
  const u32 = (i: number) => (bin.charCodeAt(i) | (bin.charCodeAt(i + 1) << 8) | (bin.charCodeAt(i + 2) << 16) | (bin.charCodeAt(i + 3) << 24)) >>> 0;
  let at = 12, rate: number | null = null, start = -1, len = 0;
  while (at + 8 <= bin.length) {
    const id = bin.slice(at, at + 4), size = u32(at + 4);
    if (id === 'fmt ' && at + 16 <= bin.length) rate = u32(at + 12);
    if (id === 'data') { start = at + 8; len = Math.min(size, bin.length - start); break; }
    at += 8 + size + (size % 2);
  }
  if (start < 0) { start = 44; len = Math.max(0, bin.length - 44); }
  const body = bin.slice(start, start + len);
  let out = '';
  for (let i = 0; i < body.length; i += 0x6000) out += btoa(body.slice(i, i + 0x6000)); // 0x6000 is a multiple of 3: no padding in the middle
  return { pcm: out, rate };
}

/** The audio in a reply: Interactions API (steps[].content[] type "audio") or the older generateContent shape (inlineData). Last block wins. */
export function pickAudio(j: any): { data: string; mime: string } | null {
  const blocks: { data: string; mime: string }[] = [];
  for (const st of Array.isArray(j?.steps) ? j.steps : []) for (const c of Array.isArray(st?.content) ? st.content : [])
    if (c?.type === 'audio' && typeof c.data === 'string' && c.data) blocks.push({ data: c.data, mime: String(c.mime_type ?? c.mimeType ?? '') });
  if (blocks.length) return blocks[blocks.length - 1];
  const part = (j?.candidates?.[0]?.content?.parts ?? []).find((p: any) => p?.inlineData?.data);
  return part ? { data: part.inlineData.data, mime: String(part.inlineData.mimeType ?? '') } : null;
}

/** Natural neural voice via Gemini TTS. Returns base64 16-bit mono PCM (24 kHz), or null so the phone/browser uses its own voice. */
export async function synthesize(env: Env, text: string, persona?: unknown, pick?: Pick | null): Promise<{ pcm: string; rate: number } | { mp3: string; rate: number } | null> {
  const clean = cleanForSpeech(redact(text));
  if (!clean) return null;
  // v5.9: Boss picked a Chirp 3 HD voice in the app: only that voice, or nothing (the app decides what happens then: Voice lock = silence, else the phone voice)
  if (pick?.engine === 'chirp') return synthChirp(env, clean, pick);
  // v5.13: Edge TTS (free, no key): answers with MP3, the phone decodes it. Same rule: that voice or nothing.
  if (pick?.engine === 'edge') return synthEdge(env, clean, pick.voice, parsePersona(persona) ?? '');
  if (!env.GEMINI_API_KEY) return null;
  if ((await getUsage(env, 'tts')) >= ttsCap(env)) return null;
  const p = parsePersona(persona), voice = pick?.engine === 'gemini' ? pick.voice : voiceFor(env, persona);
  // 3.8 TTS reads "text" word for word, so the delivery goes in speech_metadata.style (a style line in the text would be spoken aloud). Language is detected from the text.
  const style = p === 'edith' ? 'clear, crisp and confident' : p === 'jarvis' ? 'calm, polished and reassuring' : 'warm, friendly and natural, relaxed pace';
  const headers = { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY };
  const interaction = (model: string) => JSON.stringify({
    model,
    input: [{ type: 'user_input', content: [{ type: 'text', text: clean, annotations: [{ type: 'speech_metadata', style }] }] }],
    response_format: { type: 'audio', mime_type: 'audio/l16', sample_rate: 24000 },
    generation_config: { speech_config: [{ voice }] },
  });
  const classic = JSON.stringify({
    contents: [{ parts: [{ text: clean }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
  });
  const done = async (res: Response): Promise<{ pcm: string; rate: number } | null> => {
    const a = pickAudio(await res.json().catch(() => null));
    if (!a) return null;
    const wav = /wav/i.test(a.mime) || a.mime === '';
    const w = wav ? stripWav(a.data) : { pcm: a.data, rate: null };
    const rate = Number(/rate=(\d+)/.exec(a.mime)?.[1]) || w.rate || 24000;
    await bumpUsage(env, 'tts'); // only a voice that was really made counts against the daily limit
    return { pcm: w.pcm, rate };
  };
  for (const model of ttsModels(env)) {
    try {
      let res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', { method: 'POST', headers, signal: AbortSignal.timeout(15_000), body: interaction(model) });
      if (res.ok) { const r = await done(res); if (r) return r; }
      else {
        console.error('tts failed', model, res.status);
        if (res.status === 429 || res.status >= 500) continue; // busy or down: the next model is the better bet
        // request shape refused: the same model through the older generateContent shape
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers, signal: AbortSignal.timeout(15_000), body: classic });
        if (res.ok) { const r = await done(res); if (r) return r; } else console.error('tts classic failed', model, res.status);
      }
    } catch (e) { console.error('tts error', model, String(e).slice(0, 120)); }
  }
  return null;
}
