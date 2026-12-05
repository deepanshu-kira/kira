import type { Env } from '../types.ts';
import { redact } from '../security/filter.ts';
import type { CommentRow, VideoInfo } from './ytx.ts';

// v5.7 YouTube extras. Everything here is plain code (no AI, no network): comment sorting, best posting time from Boss's own uploads, and the thumbnail A/B memory.
// Text from YouTube is untrusted DATA: it is only counted and shown, never obeyed.

export type CommentKind = 'question' | 'spam' | 'praise' | 'other';
const SPAM = /(https?:\/\/|www\.|\.com\b|\.in\/|t\.me\/|wa\.me\/|telegram|\bwhats ?app\b|sub(?:scribe)? (?:to )?my|check (?:out )?my|my channel|sub4sub|sub for sub|follow me|dm me|promo ?sm|free (?:robux|gift|iphone)|giveaway|crypto|bitcoin|forex|investment|earn \$|earn money|loan|casino|betting|click (?:here|link)|link in bio|\b\d{10}\b|मेरे चैनल|सब्सक्राइब करो|चैनल देखो)/i;
const QUESTION = /(\?|？|\b(kaise|kaisey|kya|kyun|kyu|kyon|kab|kahan|kaha|kaun|kon|kitna|kitni|kitne|kidhar|konsa|kaunsa|how|what|why|when|where|which|who|can you|could you|please (?:make|tell|share|explain)|plz (?:make|tell|share)|pls (?:make|tell|share)|bataiye|batao|bata do|samjhao)\b|कैसे|क्या|क्यों|कब|कहाँ|कहां|कौन|कितना|कितनी|कितने|बताओ|बताइए|समझाओ)/i;
const PRAISE = /(\b(nice|great|awesome|amazing|love|loved|best|superb|excellent|good|thanks|thank you|thx|mast|badhiya|badiya|zabardast|shandar|kamal|jhakkas|bahut accha|bahut acha|helpful|wow|fire|legend)\b|❤|😍|🔥|👍|🙏|👏|धन्यवाद|शुक्रिया|बढ़िया|शानदार|जबरदस्त|मस्त|बहुत अच्छा)/i;

/** One comment -> spam, question, praise or other. Spam is checked first (a link plus a "?" is still spam). */
export function classifyComment(text: string): CommentKind {
  const t = String(text ?? '').trim();
  if (!t) return 'other';
  if (SPAM.test(t) || /(.)\1{9,}/.test(t) || (t.length > 20 && (t.match(/[A-Z]/g) ?? []).length / t.length > 0.7 && /[A-Z]{6,}/.test(t))) return 'spam';
  if (QUESTION.test(t)) return 'question';
  if (PRAISE.test(t)) return 'praise';
  return 'other';
}

export interface SortedComments { question: CommentRow[]; praise: CommentRow[]; other: CommentRow[]; spam: CommentRow[] }
/** Groups comments. Inside a group the most liked come first (a question many people liked matters most). */
export function sortComments(rows: CommentRow[]): SortedComments {
  const out: SortedComments = { question: [], praise: [], other: [], spam: [] };
  for (const r of rows) out[classifyComment(r.text)].push(r);
  for (const k of Object.keys(out) as CommentKind[]) out[k].sort((a, b) => b.likes - a.likes || b.replies - a.replies);
  return out;
}
/** Comments worth a reply draft, best first: questions, then praise, then the rest. Spam never gets a draft. */
export function replyCandidates(rows: CommentRow[], max: number): CommentRow[] {
  const s = sortComments(rows);
  return [...s.question, ...s.praise, ...s.other].slice(0, max);
}
export function formatTriage(rows: CommentRow[]): string {
  if (!rows.length) return 'Is video par comment nahi mile.';
  const s = sortComments(rows);
  const line = (c: CommentRow) => `${c.id} | ${c.author}: ${c.text} (${c.likes} like)`;
  const part = (title: string, list: CommentRow[], n: number) => (list.length ? `${title} (${list.length}):\n${list.slice(0, n).map(line).join('\n')}` : '');
  return [
    `Comments ${rows.length}: ${s.question.length} sawal, ${s.praise.length} tareef, ${s.spam.length} spam/links, ${s.other.length} baaki.`,
    part('SAWAL (pehle inka jawab do)', s.question, 8), part('TAREEF', s.praise, 4), part('SPAM jaisa (chhupane ke liye youtube_comment_moderate)', s.spam, 6), part('BAAKI', s.other, 4),
  ].filter(Boolean).join('\n\n');
}

// ------------------------------------------------------------------ best time to post, from Boss's OWN uploads (IST)
const DAYS = ['Ravivaar', 'Somvaar', 'Mangalvaar', 'Budhvaar', 'Guruvaar', 'Shukravaar', 'Shanivaar'];
export const SLOTS = [['subah (6-11)', 6, 11], ['dopahar (11-16)', 11, 16], ['shaam (16-21)', 16, 21], ['raat (21-6)', 21, 30]] as const;
const IST_MS = 19_800_000;
export const MIN_VIDEOS = 8, MIN_AGE_DAYS = 3;

export interface TimeSlot { day: number; slot: number; perDay: number; n: number }
export interface BestTime { kind: 'short' | 'video'; used: number; needed: number; top: TimeSlot[]; bestDay: { day: number; perDay: number; n: number } | null; bestSlot: { slot: number; perDay: number; n: number } | null }
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };

/** Views per day since upload, grouped by weekday and time slot. Only public videos old enough to have settled (3+ days). A slot needs 2+ videos to be ranked. */
export function bestPostingTimes(videos: VideoInfo[], kind: 'short' | 'video', now = Date.now()): BestTime {
  const rows: { day: number; slot: number; vpd: number }[] = [];
  for (const v of videos) {
    if (v.privacy !== 'public' || (kind === 'short') !== !!v.short) continue;
    const t = Date.parse(v.publishedAt || '');
    if (!Number.isFinite(t) || now - t < MIN_AGE_DAYS * 86_400_000) continue;
    const d = new Date(t + IST_MS), h = d.getUTCHours();
    const slot = SLOTS.findIndex(([, a, b]) => (h >= a && h < b) || (b > 24 && h < b - 24));
    rows.push({ day: d.getUTCDay(), slot: slot < 0 ? 3 : slot, vpd: v.views / Math.max(1, (now - t) / 86_400_000) });
  }
  const group = <K extends string>(key: (r: (typeof rows)[number]) => K) => {
    const m = new Map<K, number[]>(); for (const r of rows) { const k = key(r); m.set(k, [...(m.get(k) ?? []), r.vpd]); } return m;
  };
  const cells = [...group((r) => `${r.day}:${r.slot}`)].filter(([, xs]) => xs.length >= 2).map(([k, xs]) => ({ day: Number(k.split(':')[0]), slot: Number(k.split(':')[1]), perDay: median(xs), n: xs.length })).sort((a, b) => b.perDay - a.perDay);
  const days = [...group((r) => String(r.day))].filter(([, xs]) => xs.length >= 2).map(([k, xs]) => ({ day: Number(k), perDay: median(xs), n: xs.length })).sort((a, b) => b.perDay - a.perDay);
  const slots = [...group((r) => String(r.slot))].filter(([, xs]) => xs.length >= 2).map(([k, xs]) => ({ slot: Number(k), perDay: median(xs), n: xs.length })).sort((a, b) => b.perDay - a.perDay);
  return { kind, used: rows.length, needed: MIN_VIDEOS, top: cells.slice(0, 3), bestDay: days[0] ?? null, bestSlot: slots[0] ?? null };
}
export function formatBestTime(b: BestTime): string {
  const what = b.kind === 'short' ? 'Shorts' : 'lambi videos';
  if (b.used < b.needed) return `Abhi ${b.used} ${what} (public, 3+ din purani) ki history hai; sahi nateeje ke liye kam se kam ${b.needed} chahiye. Tab tak aam andaza: shaam 6-9 baje, hafte ke beech. Ye tumhare data se nahi, sirf aam rule hai.`;
  const n = (x: number) => (x >= 100 ? Math.round(x) : x.toFixed(1));
  const L = [`Tumhare ${b.used} ${what} ke hisaab se (views per din, IST):`];
  if (b.bestDay) L.push(`Sabse accha din: ${DAYS[b.bestDay.day]} (${n(b.bestDay.perDay)}/din, ${b.bestDay.n} video).`);
  if (b.bestSlot) L.push(`Sabse accha samay: ${SLOTS[b.bestSlot.slot][0]} (${n(b.bestSlot.perDay)}/din, ${b.bestSlot.n} video).`);
  if (b.top.length) L.push('Behtareen jodi:', ...b.top.map((t) => `- ${DAYS[t.day]} ${SLOTS[t.slot][0]}: ${n(t.perDay)}/din (${t.n} video)`));
  else L.push('Din + samay ki jodi ke liye abhi har jodi mein 2 video nahi hain, isliye sirf din aur samay alag alag diye.');
  L.push('Ye tumhare purane videos ka andaza hai (topic aur thumbnail ka bhi asar hota hai), pakka niyam nahi.');
  return L.join('\n');
}

// ------------------------------------------------------------------ thumbnail A/B memory
export const KEEP_THUMBS = 40;
export interface ThumbRow { id: number; video_id: string; label: string; note: string; ctr: number | null; impressions: number | null; set_at: number; measured_at: number | null }
export async function recordThumb(env: Env, videoId: string, label: string, note = ''): Promise<void> {
  try {
    await env.DB.prepare('INSERT INTO yt_thumbs(video_id,label,note,set_at) VALUES(?,?,?,?)').bind(videoId.slice(0, 20), redact(label).replace(/\s+/g, ' ').trim().slice(0, 80), redact(note).slice(0, 200), Date.now()).run();
    await env.DB.prepare('DELETE FROM yt_thumbs WHERE id <= COALESCE((SELECT id FROM yt_thumbs ORDER BY id DESC LIMIT 1 OFFSET ?),0)').bind(KEEP_THUMBS).run();
  } catch (e) { console.error('recordThumb failed', String(e).slice(0, 120)); }
}
export async function listThumbs(env: Env): Promise<ThumbRow[]> {
  return (await env.DB.prepare('SELECT id,video_id,label,note,ctr,impressions,set_at,measured_at FROM yt_thumbs ORDER BY id DESC LIMIT 15').all<ThumbRow>()).results;
}
export async function setThumbCtr(env: Env, id: number, ctr: number, impressions?: number): Promise<string> {
  if (!Number.isFinite(ctr) || ctr <= 0 || ctr > 100) return 'CTR 0 se 100 ke beech (percent) hona chahiye, jaise 6.2.';
  const imp = Number.isFinite(impressions as number) && (impressions as number) >= 0 ? Math.round(impressions as number) : null;
  const r = await env.DB.prepare('UPDATE yt_thumbs SET ctr=?, impressions=?, measured_at=? WHERE id=?').bind(Math.round(ctr * 100) / 100, imp, Date.now(), Math.round(id)).run();
  return (r.meta.changes ?? 0) > 0 ? `Thumbnail #${Math.round(id)} ka CTR ${ctr}% yaad kar liya.` : `Thumbnail #${Math.round(id)} nahi mila. youtube_thumb_results se sahi number dekho.`;
}
export function formatThumbs(rows: ThumbRow[]): string {
  if (!rows.length) return 'Abhi koi thumbnail yaad nahi hai. Dashboard ke YouTube tab se thumbnail lagaoge to apne-aap yaad rahega.';
  const day = (t: number) => new Date(t + IST_MS).toISOString().slice(0, 10);
  const L = rows.map((r) => `#${r.id} | video ${r.video_id} | "${r.label || 'bina text'}" | ${day(r.set_at)} | ${r.ctr == null ? 'CTR abhi pata nahi (YouTube Studio > Analytics > Reach mein dekho)' : `CTR ${r.ctr}%${r.impressions != null ? ` (${r.impressions} impressions)` : ''}`}`);
  const done = rows.filter((r) => r.ctr != null).sort((a, b) => (b.ctr as number) - (a.ctr as number));
  const tail = done.length >= 2 ? `\nAbhi tak sabse accha: #${done[0].id} "${done[0].label || 'bina text'}" (${done[0].ctr}%), sabse kamzor: #${done[done.length - 1].id} (${done[done.length - 1].ctr}%). Alag alag video ka CTR seedha barabar nahi hota, isliye ise andaza maano.` : '\nTulna ke liye kam se kam 2 thumbnail ka CTR chahiye. "thumbnail 4 ka CTR 6.2 hai" bolke batao.';
  return L.join('\n') + tail;
}
