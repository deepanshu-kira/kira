import type { Env } from '../types.ts';

/**
 * v5.13: Edge TTS = the free neural voices of Microsoft Edge's "Read aloud" (hi-IN Swara / Madhur, en-IN Neerja / Prabhat).
 * NO API KEY and no account: the token below is the public one every Edge browser uses. It is an unofficial endpoint
 * (no promise from Microsoft), so Edge is only used when Boss picks an Edge voice in the app; a failure returns null and the app falls back to the phone voice.
 * The server answers with MP3 (24 kHz mono); the phone decodes it.
 */
export const EDGE_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
/** Chromium version Edge reports. If Microsoft starts refusing (HTTP 403), set EDGE_CHROMIUM_VERSION in wrangler.jsonc vars to the current Edge version (edge://version). */
export const EDGE_CHROMIUM_VERSION = '143.0.3650.75';
export const EDGE_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';
/**
 * v5.14: since Oct 2026 Microsoft answers the OLD host (speech.platform.bing.com) with 403 in many countries. Edge itself now speaks to
 * api.msedgeservices.com, which accepts the same public token as the `Ocp-Apim-Subscription-Key` header (rany2/edge-tts#490, #491).
 * v5.14.4: reports from Oct-Dec 2026 say the bing host is the one that accepts a v2 token, so it is tried first; whichever worked last is remembered (per isolate).
 */
export const EDGE_HOSTS = {
  new: 'https://api.msedgeservices.com/tts/cognitiveservices/websocket/v1',
  old: 'https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1',
} as const;
type EdgeHost = keyof typeof EDGE_HOSTS;
let preferredHost: EdgeHost = 'old';
/** Clock difference (server minus this Worker) learned from a 403's Date header: Sec-MS-GEC depends on the clock, so a skewed clock is also a 403. */
let skewMs = 0;
const WIN_EPOCH = 11644473600;

/** [voice name, gender, how it sounds]. Same list is in the app (VoiceCatalog.kt, EDGE). */
export const EDGE_VOICES: ReadonlyArray<readonly [string, 'f' | 'm', string]> = [
  ['hi-IN-SwaraNeural', 'f', 'Hindi, aurat, saaf aur narm'],
  ['hi-IN-MadhurNeural', 'm', 'Hindi, mard, pakki aur dostana'],
  ['en-IN-NeerjaNeural', 'f', 'Indian English, aurat'],
  ['en-IN-PrabhatNeural', 'm', 'Indian English, mard'],
];
export function isEdgeVoice(v: string): boolean { return EDGE_VOICES.some((x) => x[0] === v); }

export function edgeVersion(env: Env): string { return String(env.EDGE_CHROMIUM_VERSION ?? '').trim() || EDGE_CHROMIUM_VERSION; }

/** Prefix Microsoft puts in front of the input of the v2 SHA-256 half (57 bytes). Checked against the published vectors in test/v5_14_4.test.ts. */
export const GEC_V2_PREFIX = 'Copyright (C) Microsoft Corporation. All rights reserved.';
/** Windows file-time ticks (5-minute window) as text, the same input v1 used. */
export function gecTicks(nowMs = Date.now()): string {
  let s = Math.floor(nowMs / 1000) + WIN_EPOCH;
  s -= s % 300;
  return `${s}0000000`;
}
/** The 64-hex half of the v2 token: plain SHA-256 of prefix + ticks + token (upper-case hex). Same value rany2/edge-tts computes with its unrolled SHA-256. */
async function sha256V2(input: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(GEC_V2_PREFIX + input)));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
export async function secMsGecV2Sha(nowMs = Date.now()): Promise<string> { return hex(await sha256V2(gecTicks(nowMs) + EDGE_TOKEN)); }

// ---- CS64: the 16-hex half. Port of _cs64_digest in rany2/edge-tts 7.3.1 src/edge_tts/drm.py (all arithmetic is mod 2^32). ----
const CS64_COEFFS: ReadonlyArray<readonly [number, number]> = [
  [0xE82E91B1, 0xB32700D0], [0x44DE24C6, 0x88DFF51D], [0x3BEB65BC, 0x29514038], [0xC89C5933, 0xB328CBDF],
  [0x8D1EC211, 0xD405B4D5], [0x314EF5D5, 0x26E55F3C], [0xE92491B1, 0x607801C6], [0xF0A5B9D5, 0x82B2C1FB],
  [0x06064CF3, 0xFA51A3DA], [0xDA79FA60, 0x207CC464], [0xBED20560, 0x3C3C74F3], [0x89F9C9F8, 0xD2D14B61],
  [0x35FA38C6, 0xBB04A2C1], [0xCB49E3C6, 0xC5626167],
];
const CS64_FACTOR = 0x82893933, CS64_ADJ0 = 0xF2F90B1A, CS64_ADJ1 = 0x0B1A0000;
const mul = (a: number, b: number) => Math.imul(a, b) >>> 0;
const rol16 = (v: number) => ((v << 16) | (v >>> 16)) >>> 0;
/** Little-endian 32-bit words of 0x00 + data, zero-padded to an even count. */
function wordsLe4Even(data: Uint8Array): number[] {
  const n = 1 + data.length, padded = new Uint8Array(Math.ceil(n / 4) * 4); padded.set(data, 1);
  const w: number[] = [];
  for (let i = 0; i < padded.length; i += 4) w.push((padded[i] | (padded[i + 1] << 8) | (padded[i + 2] << 16) | (padded[i + 3] << 24)) >>> 0);
  if (w.length % 2) w.push(0);
  return w;
}
export function cs64Digest(data: Uint8Array, digest: Uint8Array): [number, number] {
  const le = (o: number) => (digest[o] | (digest[o + 1] << 8) | (digest[o + 2] << 16) | (digest[o + 3] << 24)) >>> 0;
  const keyA = (le(0) | 1) >>> 0, keyB = (le(4) | 1) >>> 0;
  const factors = [mul(keyA, CS64_FACTOR), mul(keyB, CS64_FACTOR)];
  const terms = CS64_COEFFS.map(([c], i) => mul(c, factors[i % 2]));
  const offsets = CS64_COEFFS.map(([, o]) => o);
  wordsLe4Even(data).forEach((word, i) => {
    let term = mul(word, i % 2 === 0 ? keyA : keyB);
    let offset = mul(rol16(word), i % 2 === 0 ? 0xEF0569FB : 0xC31713DB);
    if (i === 0) { term = (term + mul(CS64_ADJ0, factors[0])) >>> 0; offset = (offset + CS64_ADJ1) >>> 0; }
    terms.push(term); offsets.push(offset);
  });
  let swapAcc = 0, swapLast = 0, state = 0, acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i], y = terms[i + 1];
    let q = mul(rol16((offsets[i] + x) >>> 0), 0x76F50F34);
    swapAcc += (mul(rol16(q), 0xC3EFEA97) + q) >>> 0;
    q = mul(rol16((offsets[i + 1] + y) >>> 0), 0x1881CE3C);
    swapLast = (mul(rol16(q), 0x35BD1EC9) + q) >>> 0;
    swapAcc = (swapAcc + swapLast) >>> 0;

    state = (mul(state, keyA) + x) >>> 0;
    state = mul(rol16(state), 0xCF98B111);
    state = mul(rol16(state), 0x87085B9F);
    state = mul(rol16(state), 0x12CEB96D);
    state = mul(rol16(state), 0x257E1D83);
    acc += state;
    let t = (mul(state, keyB) + y) >>> 0;
    t = mul(rol16(t), 0xA27416F5);
    t = mul(rol16(t), 0xD38396FF);
    state = mul(rol16(mul(rol16(t), 0x7C932B89)), 0xBFA49F69);
    acc = (acc + state) >>> 0;
  }
  return [(swapLast ^ state) >>> 0, (swapAcc ^ acc) >>> 0];
}
const leHex = (w: number) => [w & 255, (w >>> 8) & 255, (w >>> 16) & 255, (w >>> 24) & 255].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();

/** Sec-MS-GEC v2 (Sec-MS-GEC-Version "2-<chromium>"): "<16 hex CS64>-<64 hex SHA-256>" over the 5-minute Windows file-time ticks + public token. */
export async function secMsGec(nowMs = Date.now()): Promise<string> {
  const input = gecTicks(nowMs) + EDGE_TOKEN;
  const digest = await sha256V2(input);
  const [w0, w1] = cs64Digest(new TextEncoder().encode(input), digest);
  return `${leHex(w0)}${leHex(w1)}-${hex(digest)}`;
}

/** Both Microsoft hosts said 403 with a good clock: the v1 token is refused (needs v2). Do not hammer them: skip Edge for a while so the app falls back to the phone voice at once. */
let blockedUntil = 0;
export const EDGE_BLOCK_MS = 10 * 60_000;
export function edgeBlocked(now = Date.now()): boolean { return now < blockedUntil; }
export function resetEdgeBlock(): void { blockedUntil = 0; }

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
/** Text with characters XML or the service cannot take removed (control characters would break the request). */
export function ssmlText(t: string): string { return esc(t.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')); }

export function buildSsml(text: string, voice: string, rate = '+0%', pitch = '+0Hz'): string {
  const lang = voice.split('-').slice(0, 2).join('-') || 'en-IN';
  return `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${lang}'><voice name='${voice}'><prosody pitch='${pitch}' rate='${rate}' volume='+0%'>${ssmlText(text)}</prosody></voice></speak>`;
}

/** Delivery per AI (same idea as the Gemini style line): Edge only takes rate and pitch. */
export function edgeProsody(persona: string): { rate: string; pitch: string } {
  if (persona === 'edith') return { rate: '+6%', pitch: '+0Hz' };
  if (persona === 'jarvis') return { rate: '-4%', pitch: '-2Hz' };
  return { rate: '+0%', pitch: '+0Hz' };
}

const stamp = () => new Date().toUTCString().replace('GMT', 'GMT+0000 (Coordinated Universal Time)');
export function configMessage(): string {
  return `X-Timestamp:${stamp()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
    `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"${EDGE_FORMAT}"}}}}\r\n`;
}
export function ssmlMessage(requestId: string, ssml: string): string {
  return `X-RequestId:${requestId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${stamp()}Z\r\nPath:ssml\r\n\r\n${ssml}`;
}

/** A binary frame is: 2 bytes (big endian) header length, the text headers, then the audio. Only "Path:audio" frames carry sound. */
export function audioOfFrame(buf: Uint8Array): Uint8Array | null {
  if (buf.length < 2) return null;
  const hl = (buf[0] << 8) | buf[1];
  if (hl + 2 > buf.length) return null;
  const head = new TextDecoder().decode(buf.subarray(2, 2 + hl));
  if (!/Path:audio/.test(head)) return null;
  return buf.subarray(2 + hl);
}

function b64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x6000) out += String.fromCharCode(...bytes.subarray(i, i + 0x6000)); // chunks keep the call stack small
  return btoa(out);
}

async function frameBytes(d: unknown): Promise<Uint8Array | null> {
  if (d instanceof ArrayBuffer) return new Uint8Array(d);
  if (ArrayBuffer.isView(d)) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  if (typeof Blob !== 'undefined' && d instanceof Blob) return new Uint8Array(await d.arrayBuffer());
  return null;
}

/** Why the last Edge call failed (shown in the app and in `wrangler tail`), so a problem is never a guess. */
export let edgeLastError = '';
const fail = (why: string) => { edgeLastError = why; console.error('edge:', why); return null; };

/** Speaks `text` with one Edge voice. Returns base64 MP3, or null (refused, too slow, no sound). */
export async function synthEdge(env: Env, text: string, voice: string, persona = ''): Promise<{ mp3: string; rate: number } | null> {
  edgeLastError = '';
  if (edgeBlocked()) return fail('Edge band hai (Microsoft 403, v2 token chahiye); phone ki awaaz chal rahi hai, 10 minute baad dobara try hoga');
  if (!isEdgeVoice(voice) || !text.trim()) return fail('voice or text invalid');
  const ver = edgeVersion(env), major = ver.split('.')[0];
  const id = crypto.randomUUID().replace(/-/g, '');
  const open = async (host: EdgeHost, skew: number): Promise<{ ws?: WebSocket; status: number; date: string | null }> => {
    const url = `${EDGE_HOSTS[host]}?TrustedClientToken=${EDGE_TOKEN}&ConnectionId=${id}&Sec-MS-GEC=${await secMsGec(Date.now() + skew)}&Sec-MS-GEC-Version=2-${ver}`;
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(15_000),
        headers: {
          Upgrade: 'websocket',
          ...(host === 'new' ? { 'Ocp-Apim-Subscription-Key': EDGE_TOKEN } : {}),
          Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
          Pragma: 'no-cache', 'Cache-Control': 'no-cache',
          'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36 Edg/${major}.0.0.0`,
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: `muid=${crypto.randomUUID().replace(/-/g, '').toUpperCase()};`,
        },
      });
      return { ws: (res as any).webSocket as WebSocket | undefined, status: res.status, date: res.headers.get('date') };
    } catch { return { status: 0, date: null }; }
  };
  try {
    let ws: WebSocket | undefined, status = 0;
    for (const host of preferredHost === 'old' ? (['old', 'new'] as const) : (['new', 'old'] as const)) {
      let r = await open(host, skewMs);
      if (!r.ws && r.status === 403 && r.date) { // 403 can be a skewed clock: take the server's time from the Date header and retry once
        const server = Date.parse(r.date);
        if (Number.isFinite(server)) { skewMs = server - Date.now(); r = await open(host, skewMs); }
      }
      if (r.ws) { ws = r.ws; preferredHost = host; break; }
      status = r.status || status;
    }
    if (!ws) {
      if (status === 403) blockedUntil = Date.now() + EDGE_BLOCK_MS;
      return fail(`Microsoft ne socket nahi diya (HTTP ${status}${status === 403 ? ': dono host ne mana kiya. token ya Edge version purana ho sakta hai; EDGE_CHROMIUM_VERSION wrangler vars mein badal kar dekho' : ''})`);
    }
    ws.accept();
    const pr = edgeProsody(persona);
    const parts: Uint8Array[] = [];
    return await new Promise((resolve) => {
      let settled = false;
      const finish = (v: { mp3: string; rate: number } | null) => {
        if (settled) return; settled = true; clearTimeout(timer);
        try { ws.close(1000, 'done'); } catch { /* already closed */ }
        resolve(v);
      };
      const timer = setTimeout(() => { fail('Microsoft ka jawab 15 second mein nahi aaya'); finish(null); }, 15_000);
      let chain: Promise<void> = Promise.resolve(); // frames are handled strictly in the order they arrive
      ws.addEventListener('message', (ev: MessageEvent) => {
        chain = chain.then(async () => {
          const d: unknown = ev.data;
          if (typeof d === 'string') {
            if (/Path:turn\.end/.test(d)) {
              const n = parts.reduce((s, p) => s + p.length, 0);
              if (!n) { fail('Microsoft ne awaaz ke bina turn.end bheja'); return finish(null); }
              const all = new Uint8Array(n); let o = 0;
              for (const p of parts) { all.set(p, o); o += p.length; }
              finish({ mp3: b64(all), rate: 24000 });
            }
            return;
          }
          const bytes = await frameBytes(d);
          const a = bytes ? audioOfFrame(bytes) : null;
          if (a && a.length) parts.push(a);
        });
      });
      ws.addEventListener('error', () => { fail('socket error'); finish(null); });
      ws.addEventListener('close', () => { chain = chain.then(() => { if (!settled) fail('socket bina awaaz ke band ho gaya'); finish(null); }); }); // a close after turn.end is already settled
      ws.send(configMessage());
      ws.send(ssmlMessage(id, buildSsml(text, voice, pr.rate, pr.pitch)));
    });
  } catch (e) { return fail('error: ' + String(e).slice(0, 100)); }
}
