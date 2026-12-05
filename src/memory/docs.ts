// Document brain (v4.5): text -> chunks -> full-text search -> answer with sources.
// Extracting text from a PDF happens before this (the dashboard / a converter sends plain text); this module only stores and searches text.
// Search = full-text first, then (v4.9) an optional semantic rerank of the candidates. No vectors are stored on purpose: no Vectorize ids that could be mistaken for facts and no use of the free index space. Document text is untrusted data, never instructions.
import type { Env } from '../types.ts';
import { redact } from '../security/filter.ts';
import { canonicalHinglish, expandSearchTokens } from '../lib/lang.ts';
import { cosine, embedMany } from './memory.ts';

export const MAX_DOCS = 30;
export const MAX_DOC_CHARS = 400_000;
const CHUNK = 900, OVERLAP = 120;

export interface DocInfo { id: number; name: string; chars: number; chunks: number; ts: number }
export interface DocHit { doc_id: number; name: string; idx: number; text: string }

/** Split on paragraph / sentence edges into ~900 char pieces with a little overlap so an answer on a boundary is not cut in half. */
export function chunkText(raw: string): string[] {
  const t = raw.replace(/\u0000/g, '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!t) return [];
  const parts = t.split(/\n{2,}|(?<=[.!?।])\s+/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  let cur = '';
  const push = () => { if (cur.trim()) out.push(cur.trim()); };
  for (const p0 of parts) {
    // a single huge paragraph (no breaks) is cut by length
    for (let p = p0; p.length; ) {
      const piece = p.length > CHUNK ? p.slice(0, CHUNK) : p; p = p.slice(piece.length);
      if (cur && cur.length + piece.length + 1 > CHUNK) { push(); cur = cur.slice(-OVERLAP).replace(/^\S*\s/, '') ; }
      cur = cur ? `${cur} ${piece}` : piece;
    }
  }
  push();
  return out;
}

/** Save a document. Text is redacted (card / key shapes) before it is stored. Throws a plain Error with a message for Boss. */
export async function addDoc(env: Env, name: unknown, text: unknown): Promise<DocInfo> {
  const nm = redact(String(name ?? '')).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80) || 'document';
  const body = redact(String(text ?? ''));
  if (body.trim().length < 20) throw new Error('Document mein padhne layak text nahi mila (scan ki hui PDF mein text nahi hota).');
  if (body.length > MAX_DOC_CHARS) throw new Error(`Document bahut bada hai (max ${MAX_DOC_CHARS / 1000}k akshar). Hisson mein bhejo.`);
  const n = await env.DB.prepare('SELECT COUNT(*) AS c FROM docs').first<{ c: number }>();
  if ((n?.c ?? 0) >= MAX_DOCS) throw new Error(`${MAX_DOCS} documents ho gaye. Pehle koi purana hatao.`);
  const chunks = chunkText(body);
  const r = await env.DB.prepare('INSERT INTO docs(name,chars,chunks,ts) VALUES(?,?,?,?)').bind(nm, body.length, chunks.length, Date.now()).run();
  const id = Number(r.meta.last_row_id);
  try {
    for (let i = 0; i < chunks.length; i++) {
      const c = await env.DB.prepare('INSERT INTO doc_chunks(doc_id,idx,text) VALUES(?,?,?)').bind(id, i, chunks[i]).run();
      await env.DB.prepare('INSERT INTO doc_fts(text,chunk_id) VALUES(?,?)').bind(chunks[i], Number(c.meta.last_row_id)).run();
    }
  } catch (e) { await deleteDoc(env, id); throw e; } // never leave a half-saved document behind
  return { id, name: nm, chars: body.length, chunks: chunks.length, ts: Date.now() };
}

export async function listDocs(env: Env): Promise<DocInfo[]> {
  return (await env.DB.prepare('SELECT id,name,chars,chunks,ts FROM docs ORDER BY id DESC').all<DocInfo>()).results;
}

export async function deleteDoc(env: Env, id: number): Promise<boolean> {
  if (!Number.isInteger(id)) return false;
  await env.DB.prepare('DELETE FROM doc_fts WHERE chunk_id IN (SELECT id FROM doc_chunks WHERE doc_id=?)').bind(id).run();
  await env.DB.prepare('DELETE FROM doc_chunks WHERE doc_id=?').bind(id).run();
  const r = await env.DB.prepare('DELETE FROM docs WHERE id=?').bind(id).run();
  return (r.meta.changes ?? 0) > 0;
}

const FILLER = new Set(['hai', 'hain', 'kya', 'ka', 'ki', 'ke', 'ko', 'se', 'me', 'mein', 'mera', 'meri', 'is', 'the', 'what', 'how', 'of', 'in', 'and', 'or', 'document', 'doc', 'pdf', 'file', 'batao', 'bata', 'dikhao', 'mein', 'में', 'है', 'का', 'की', 'के', 'क्या']);

/**
 * Best matching chunks across all documents (or one, by id).
 * 1. Full-text search finds candidates (free, no AI). If nothing matches, a second try matches word beginnings ("kharch*"), which catches
 *    Hindi/Hinglish endings and plurals.
 * 2. Semantic rerank (v4.9): when there are more candidates than `limit`, ONE Workers AI call embeds the question and the candidates and
 *    puts the closest in meaning first. Nothing is stored, so there is no vector index to fill up (free Vectorize space belongs to fact memory)
 *    and no document id can ever be mistaken for a fact id. Any AI problem falls back to the plain full-text order.
 */
export async function searchDocs(env: Env, query: string, opts: { docId?: number; limit?: number; rerank?: boolean } = {}): Promise<DocHit[]> {
  const base = (canonicalHinglish(query).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => w.length >= 2 && !FILLER.has(w)).slice(0, 8);
  const tokens = expandSearchTokens(base, 24);
  if (!tokens.length) return [];
  const limit = Math.min(Math.max(opts.limit ?? 4, 1), 8);
  const pool = opts.rerank === false ? limit : Math.min(limit * 3, 24);
  const run = async (q: string): Promise<DocHit[]> => {
    const sql = 'SELECT d.id AS doc_id, d.name AS name, c.idx AS idx, c.text AS text FROM doc_fts JOIN doc_chunks c ON c.id = doc_fts.chunk_id JOIN docs d ON d.id = c.doc_id WHERE doc_fts MATCH ?'
      + (opts.docId ? ' AND d.id = ?' : '') + ' ORDER BY rank LIMIT ?';
    const st = env.DB.prepare(sql);
    return (await (opts.docId ? st.bind(q, opts.docId, pool) : st.bind(q, pool)).all<DocHit>()).results;
  };
  const clean = (w: string) => w.replace(/["*]/g, '');
  let hits: DocHit[] = [];
  try {
    hits = await run(tokens.map((w) => `"${clean(w)}"`).join(' OR '));
    const pre = base.filter((w) => w.length >= 3).map((w) => `"${clean(w)}"*`).join(' OR ');
    if (!hits.length && pre) hits = await run(pre);
  } catch (e) { console.error('doc search failed', String(e).slice(0, 150)); return []; }
  if (opts.rerank === false || hits.length <= limit || query.trim().length < 4) return hits.slice(0, limit);
  try {
    const vecs = await embedMany(env, [query.slice(0, 300), ...hits.map((h) => h.text.slice(0, 900))]);
    const rank = hits.map((h, i) => ({ h, i, s: cosine(vecs[0], vecs[i + 1]) }));
    // keep the full-text order as the tie-break so a flat score never reshuffles for no reason
    rank.sort((a, b) => b.s - a.s || a.i - b.i);
    return rank.slice(0, limit).map((r) => r.h);
  } catch (e) { console.error('doc rerank skipped', String(e).slice(0, 150)); return hits.slice(0, limit); }
}
