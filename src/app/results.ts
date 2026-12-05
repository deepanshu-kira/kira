import type { Env } from '../types.ts';
import { redact } from '../security/filter.ts';

// v5.7 "Nateeje" (Results): one place where every answer and every generated file lands, so nothing is lost when a chat is cleared,
// the phone was locked, quiet hours held a message, or a video/thumbnail was made in the dashboard and the tab was closed.
//   answer: an automation's result, a brief, a teammate's reply (team_ask), a YouTube SEO / idea draft, or a chat answer Boss pins.
//   file:   a thumbnail, video, picture or document made in the dashboard (stored in D1 as small base64 pieces, 8 MB at most).
// Everything here is DATA for display: the dashboard shows text with textContent, and a file is only ever served as a download (nosniff, attachment).

export const MAX_TEXT = 12_000;
export const MAX_FILE_BYTES = 8_000_000;
const CHUNK_BYTES = 600_000; // 600 kB of file = 800 kB of base64 per D1 row
export const KEEP_ANSWERS = 80, KEEP_FILES = 15;
/** Only these file types are stored (no html, svg or scripts). */
export const FILE_TYPES = /^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm)|audio\/(mpeg|mp4|ogg|webm|wav)|application\/pdf|text\/(plain|csv))$/;

export class ResultRefusal extends Error {}
export interface ResultRow { id: number; kind: 'answer' | 'file'; source: string; title: string; text: string; mime: string; fname: string; bytes: number; seen: number; ts: number }

const cleanLine = (s: unknown, n: number) => redact(String(s ?? '')).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** Keeps one answer. Never throws (a failed save must not break the answer itself). */
export async function saveAnswer(env: Env, o: { source: string; title: string; text: string }): Promise<number | null> {
  try {
    const text = redact(String(o.text ?? '')).replace(/\u0000/g, '').trim().slice(0, MAX_TEXT);
    if (!text) return null;
    const title = cleanLine(o.title, 120) || cleanLine(text.split('\n')[0], 120) || 'Jawab';
    const r = await env.DB.prepare("INSERT INTO results(kind,source,title,text,ts) VALUES('answer',?,?,?,?)").bind(cleanLine(o.source, 20), title, text, Date.now()).run();
    await env.DB.prepare("DELETE FROM results WHERE kind='answer' AND id <= COALESCE((SELECT id FROM results WHERE kind='answer' ORDER BY id DESC LIMIT 1 OFFSET ?),0)").bind(KEEP_ANSWERS).run();
    return Number(r.meta.last_row_id) || null;
  } catch (e) { console.error('saveAnswer failed', String(e).slice(0, 120)); return null; }
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export const safeName = (s: unknown, mime: string): string => {
  const ext = mime.split('/')[1]?.replace('mpeg', 'mp3').replace('plain', 'txt').replace('jpeg', 'jpg') ?? 'bin';
  const base = String(s ?? '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'kira-file';
  return `${base}.${ext}`;
};

/** Keeps one generated file. Throws ResultRefusal with a plain Hinglish reason when it cannot be kept. */
export async function saveFile(env: Env, o: { source: string; title: string; fname?: string; mime: string; bytes: Uint8Array }): Promise<number> {
  const mime = String(o.mime ?? '').split(';')[0].trim().toLowerCase();
  if (!FILE_TYPES.test(mime)) throw new ResultRefusal('Is type ki file yahan save nahi hoti.');
  if (!o.bytes.length) throw new ResultRefusal('File khali hai.');
  if (o.bytes.length > MAX_FILE_BYTES) throw new ResultRefusal(`File ${MAX_FILE_BYTES / 1e6} MB se badi hai, isliye yahan save nahi hui. Download kar lo.`);
  const title = cleanLine(o.title, 120) || 'File';
  const r = await env.DB.prepare("INSERT INTO results(kind,source,title,mime,fname,bytes,ts) VALUES('file',?,?,?,?,?,?)")
    .bind(cleanLine(o.source, 20) || 'dashboard', title, mime, safeName(o.fname || title, mime), o.bytes.length, Date.now()).run();
  const id = Number(r.meta.last_row_id);
  try {
    for (let i = 0, n = 0; i < o.bytes.length; i += CHUNK_BYTES, n++) {
      await env.DB.prepare('INSERT INTO result_chunks(result_id,idx,data) VALUES(?,?,?)').bind(id, n, toBase64(o.bytes.subarray(i, i + CHUNK_BYTES))).run();
    }
  } catch (e) { await deleteResult(env, id); throw new ResultRefusal('File save nahi ho payi, dobara try karo.'); }
  // only the newest KEEP_FILES files stay (files are big)
  const old = await env.DB.prepare("SELECT id FROM results WHERE kind='file' ORDER BY id DESC LIMIT -1 OFFSET ?").bind(KEEP_FILES).all<{ id: number }>();
  for (const x of old.results) await deleteResult(env, x.id);
  return id;
}

export async function listResults(env: Env, kind = ''): Promise<ResultRow[]> {
  const where = kind === 'answer' || kind === 'file' ? 'WHERE kind=?' : '';
  const st = env.DB.prepare(`SELECT id,kind,source,title,text,mime,fname,bytes,seen,ts FROM results ${where} ORDER BY id DESC LIMIT 60`);
  const { results } = await (where ? st.bind(kind) : st).all<ResultRow>();
  return results;
}
export async function unseenCount(env: Env): Promise<number> {
  return Number((await env.DB.prepare('SELECT COUNT(*) AS n FROM results WHERE seen=0').first<{ n: number }>())?.n ?? 0);
}
export async function markSeen(env: Env): Promise<void> { await env.DB.prepare('UPDATE results SET seen=1 WHERE seen=0').run(); }

export async function loadFile(env: Env, id: number): Promise<{ mime: string; fname: string; bytes: Uint8Array } | null> {
  const row = await env.DB.prepare("SELECT mime,fname,bytes FROM results WHERE id=? AND kind='file'").bind(id).first<{ mime: string; fname: string; bytes: number }>();
  if (!row) return null;
  const { results } = await env.DB.prepare('SELECT data FROM result_chunks WHERE result_id=? ORDER BY idx').bind(id).all<{ data: string }>();
  const parts = results.map((r) => fromBase64(r.data));
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out.length === row.bytes ? { mime: row.mime, fname: row.fname, bytes: out } : null;
}

export async function deleteResult(env: Env, id: number): Promise<boolean> {
  const [, r] = await env.DB.batch([
    env.DB.prepare('DELETE FROM result_chunks WHERE result_id=?').bind(id),
    env.DB.prepare('DELETE FROM results WHERE id=?').bind(id),
  ]);
  return (r.meta.changes ?? 0) > 0;
}

/** Tool results worth keeping: long drafts, audits and teammates' answers (not small lookups). */
export const KEEP_TOOL = /^(studio_(?!plan_|niche_)|youtube_analy|team_ask$)/;
export const KEEP_MIN_CHARS = 300;
export function keepTitle(tool: string, text: string): string {
  const first = text.split('\n').map((l) => l.trim()).find((l) => l.length > 3) ?? tool;
  return `${tool.replace(/_/g, ' ')}: ${first}`.slice(0, 120);
}
