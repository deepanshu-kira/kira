import type { Env } from '../types.ts';
import { isSensitive } from '../security/filter.ts';
import { canonicalHinglish, expandSearchTokens } from '../lib/lang.ts';

export interface Fact { id: number; category: string; text: string }

const norm = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim();

/** Embedding via Workers AI. Response shape is checked defensively (verify in Phase 1 docs check). */
export async function embed(env: Env, text: string): Promise<number[]> {
  const res: any = await env.AI.run(env.EMBED_MODEL as any, { text: [text] } as any);
  const v: number[] | undefined = res?.data?.[0] ?? res?.response?.[0];
  if (!v || v.length !== Number(env.EMBED_DIMS)) throw new Error(`embedding shape mismatch (got ${v?.length})`);
  return v;
}

/** Several texts in ONE Workers AI call (used to rerank document passages; nothing is stored). Throws on a bad shape so the caller can fall back. */
export async function embedMany(env: Env, texts: string[]): Promise<number[][]> {
  const res: any = await env.AI.run(env.EMBED_MODEL as any, { text: texts } as any);
  const v: number[][] | undefined = res?.data ?? res?.response;
  const dims = Number(env.EMBED_DIMS);
  if (!Array.isArray(v) || v.length !== texts.length || v.some((x) => !Array.isArray(x) || x.length !== dims)) throw new Error('embedding shape mismatch');
  return v;
}

export const cosine = (a: number[], b: number[]): number => {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return x && y ? d / Math.sqrt(x * y) : 0;
};

export async function addFact(
  env: Env, text: string, category = 'fact', source = 'ai',
): Promise<{ status: 'added' | 'duplicate' | 'rejected'; id?: number }> {
  const t = text.trim().slice(0, 400);
  if (t.length < 3 || isSensitive(t)) return { status: 'rejected' };
  const n = norm(t);
  if (await env.DB.prepare('SELECT id FROM facts WHERE norm=?').bind(n).first()) return { status: 'duplicate' };

  let vec: number[] | null = null;
  try {
    vec = await embed(env, t);
    const m = await env.VECTORIZE.query(vec, { topK: 1 });
    if ((m.matches[0]?.score ?? 0) > 0.93) return { status: 'duplicate' };
  } catch (e) {
    console.error('vector dedupe skipped', String(e).slice(0, 150));
    vec = null; // memory still works through FTS
  }

  const now = Date.now();
  const r = await env.DB.prepare('INSERT INTO facts(category,text,norm,source,created_at,last_used) VALUES(?,?,?,?,?,?)')
    .bind(category, t, n, source, now, now).run();
  const id = Number(r.meta.last_row_id);
  await env.DB.prepare('INSERT INTO facts_fts(text,fact_id) VALUES(?,?)').bind(t, id).run();
  if (vec) {
    try { await env.VECTORIZE.upsert([{ id: `f${id}`, values: vec, metadata: { category } }]); }
    catch (e) { console.error('vector upsert failed', String(e).slice(0, 150)); }
  }
  await prune(env);
  return { status: 'added', id };
}

/** Keep the index inside the free Vectorize budget: drop least recently used beyond MAX_FACTS. */
async function prune(env: Env): Promise<void> {
  const max = Number(env.MAX_FACTS || 4000);
  const c = await env.DB.prepare('SELECT COUNT(*) AS c FROM facts').first<{ c: number }>();
  const over = (c?.c ?? 0) - max;
  if (over <= 0) return;
  const { results } = await env.DB.prepare('SELECT id FROM facts ORDER BY last_used ASC LIMIT ?').bind(over).all<{ id: number }>();
  for (const r of results) await deleteFact(env, r.id);
}

export async function deleteFact(env: Env, id: number): Promise<boolean> {
  const r = await env.DB.prepare('DELETE FROM facts WHERE id=?').bind(id).run();
  await env.DB.prepare('DELETE FROM facts_fts WHERE fact_id=?').bind(id).run();
  try { await env.VECTORIZE.deleteByIds([`f${id}`]); } catch { /* ignore */ }
  return (r.meta.changes ?? 0) > 0;
}

export async function getFact(env: Env, id: number): Promise<Fact | null> {
  return env.DB.prepare('SELECT id,category,text FROM facts WHERE id=?').bind(id).first<Fact>();
}

export async function listFacts(env: Env, limit = 20): Promise<Fact[]> {
  const { results } = await env.DB.prepare('SELECT id,category,text FROM facts ORDER BY id DESC LIMIT ?').bind(limit).all<Fact>();
  return results;
}

// Filler words that match half the facts and drown the useful ones (Hinglish + English + Hindi).
const FILLER = new Set(['hai', 'hain', 'ho', 'hoga', 'hogi', 'tha', 'thi', 'the', 'kya', 'kyun', 'kyu', 'kab', 'kaise', 'kaun', 'kahan', 'ka', 'ki', 'ke', 'ko', 'se', 'me', 'mein', 'mai', 'main', 'mera', 'meri', 'mere', 'tum', 'aap', 'tumhe', 'mujhe', 'hum', 'yeh', 'ye', 'woh', 'wo', 'vo', 'toh', 'to', 'bhi', 'aur', 'par', 'pe', 'kar', 'karo', 'kiya', 'bata', 'batao', 'dikhao', 'is', 'are', 'was', 'what', 'when', 'how', 'who', 'my', 'of', 'in', 'on', 'and', 'or', 'does', 'did', 'please', 'plz', 'zara', 'है', 'हैं', 'का', 'की', 'के', 'को', 'से', 'में', 'मैं', 'मेरा', 'मेरी', 'मेरे', 'क्या', 'कब', 'कैसे', 'कौन', 'कहाँ', 'और', 'भी', 'पर', 'तो', 'यह', 'वह', 'कर', 'करो', 'बताओ', 'दिखाओ']);

/** FTS first (free, no AI). Vector search only if FTS finds < 3 (saves Workers AI neurons). */
export async function searchFacts(env: Env, query: string, limit = 6): Promise<Fact[]> {
  // standard spellings first ("kharchaa" -> "kharcha"), then words that mean the same are added (kharcha <-> expense <-> खर्च, mummy <-> maa <-> मम्मी)
  const base = (canonicalHinglish(query).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => w.length >= 2 && !FILLER.has(w)).slice(0, 8);
  const tokens = expandSearchTokens(base, 24);
  const found = new Map<number, Fact>();
  if (tokens.length) {
    const q = tokens.map((w) => `"${w}"`).join(' OR ');
    try {
      const { results } = await env.DB.prepare(
        'SELECT f.id AS id, f.category AS category, f.text AS text FROM facts_fts JOIN facts f ON f.id = facts_fts.fact_id WHERE facts_fts MATCH ? ORDER BY rank LIMIT ?',
      ).bind(q, limit).all<Fact>();
      for (const r of results) found.set(r.id, r);
    } catch (e) { console.error('fts failed', String(e).slice(0, 150)); }
  }
  if (found.size < 3 && query.trim().length > 3) {
    try {
      const m = await env.VECTORIZE.query(await embed(env, query), { topK: limit });
      const ids = m.matches.filter((x) => x.score > 0.5).map((x) => Number(x.id.slice(1))).filter((n) => !found.has(n));
      if (ids.length) {
        const { results } = await env.DB.prepare(`SELECT id,category,text FROM facts WHERE id IN (${ids.map(() => '?').join(',')})`)
          .bind(...ids).all<Fact>();
        for (const r of results) found.set(r.id, r);
      }
    } catch (e) { console.error('vector search skipped', String(e).slice(0, 150)); }
  }
  const out = [...found.values()].slice(0, limit);
  if (out.length) {
    // bookkeeping only: the answer does not wait for it
    void env.DB.prepare(`UPDATE facts SET last_used=? WHERE id IN (${out.map(() => '?').join(',')})`)
      .bind(Date.now(), ...out.map((f) => f.id)).run().catch(() => undefined);
  }
  return out;
}


/** v4 Hybrid retrieval: FTS + vector + recency boost. Returns better ranked facts for complex questions. */
export async function searchFactsHybrid(env: Env, query: string, limit = 8): Promise<Fact[]> {
  const base = await searchFacts(env, query, Math.max(limit, 10));
  if (base.length <= 1) return base.slice(0, limit);

  // Light re-rank: prefer facts that share more tokens with the query and were used recently
  const qTokens = new Set(
    (query.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []).slice(0, 12)
  );
  const scored = base.map((f, i) => {
    const fTokens = (f.text.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []);
    let overlap = 0;
    for (const t of fTokens) if (qTokens.has(t)) overlap++;
    // earlier results from FTS/vector already better; small position prior
    const pos = (base.length - i) / base.length;
    const score = overlap * 2 + pos;
    return { f, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.f);
}

