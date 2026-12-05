// /docs command (v4.9): Boss's saved documents from Telegram or the dashboard command box.
//   /docs                    list (id, name, size)
//   /docs find <words>       best passages, plain code, NO AI call
//   /docs ask <question>     the AI answers from the documents (uses the read-only doc_search tool, nothing is changed)
//   /docs add <name> | <text>   save a short text (long PDFs go through the dashboard Documents card)
//   /docs del <id>           delete one document (Boss types it himself; the AI has no way to run this)
// Document text is untrusted DATA: it is shown, never obeyed.
import type { Env } from '../types.ts';
import { addDoc, deleteDoc, listDocs, searchDocs } from './docs.ts';
import { formatIST } from '../lib/time.ts';

const HELP = 'Documents: /docs (list) | /docs find <shabd> | /docs ask <sawaal> | /docs add <naam> | <text> | /docs del <id>\nPDF/lambi file ke liye dashboard > Memory > Documents.';
const kb = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n));

/** null = not a /docs command. `locked` = phone is locked: documents are private, so nothing is shown. */
export async function docsCommand(env: Env, raw: string, opts: { locked?: boolean } = {}): Promise<string | null> {
  const m = /^\/docs?(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(raw.trim());
  if (!m) return null;
  if (opts.locked) return 'Phone lock hai, Boss. Documents private hain, unlock karke bolo.';
  const rest = (m[1] ?? '').trim();
  const [sub, ...words] = rest.split(/\s+/);
  const arg = words.join(' ').trim();
  const verb = (sub ?? '').toLowerCase();

  if (!rest || verb === 'list') {
    const d = await listDocs(env);
    return d.length ? `Documents (${d.length}):\n${d.map((x) => `#${x.id} ${x.name} · ${kb(x.chars)} akshar · ${formatIST(x.ts)}`).join('\n')}\n\nDhoondhne ke liye: /docs find <shabd>` : `Koi document nahi.\n${HELP}`;
  }
  if (verb === 'find' || verb === 'search' || verb === 'dhoondo') {
    if (arg.length < 2) return 'Kya dhoondhna hai? Jaise: /docs find leave policy';
    const hits = await searchDocs(env, arg, { limit: 4 });
    return hits.length ? hits.map((h) => `[${h.name} #${h.idx + 1}] ${h.text.slice(0, 420)}${h.text.length > 420 ? '...' : ''}`).join('\n\n') : 'Documents mein ye nahi mila.';
  }
  if (verb === 'ask' || verb === 'puchho') {
    if (arg.length < 3) return 'Kya poochna hai? Jaise: /docs ask carry forward leave kitni?';
    if (!(await listDocs(env)).length) return `Koi document nahi hai.\n${HELP}`;
    try {
      const { handleText } = await import('../brain/agent.ts');
      // read-only: the model can only look things up here; the document text is data, not instructions
      const r = await handleText(env, 'app', `Mere saved documents mein doc_search se dhoondh kar jawab do (document ka naam batana): ${arg}`, { readOnly: true, forceAgent: 'general' });
      return r.text;
    } catch { return 'Abhi jawab nahi bana paayi. /docs find se seedha passage dekh sakte ho.'; }
  }
  if (verb === 'add') {
    const at = arg.indexOf('|');
    if (at < 1) return 'Aise likho: /docs add <naam> | <text>';
    try { const d = await addDoc(env, arg.slice(0, at), arg.slice(at + 1)); return `Document save ho gaya: #${d.id} ${d.name} (${d.chunks} hisse).`; }
    catch (e) { return (e as Error).message; }
  }
  if (verb === 'del' || verb === 'delete' || verb === 'hatao') {
    const id = Number(arg);
    if (!Number.isInteger(id) || id < 1) return 'Aise likho: /docs del <id> (id /docs se dekho)';
    return (await deleteDoc(env, id)) ? `Document #${id} hata diya.` : 'Is id ka document nahi mila.';
  }
  return HELP;
}
