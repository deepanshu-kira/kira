export interface ModelOut {
  say: string;
  spoken: string;
  tool: { name: string; args: Record<string, unknown> } | null;
  remember: string[];
  plan?: string;
}

function tryParse(s: string): any | undefined {
  try { return JSON.parse(s); } catch { /* fall through */ }
  try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch { return undefined; }
}

/** Model must answer JSON; if it does not, treat the raw text as the spoken reply (never crash).
 *  Models sometimes add words around the JSON, leave a trailing comma, or cut it off: the object is dug out when it can be, and raw JSON is never shown to Boss. */
export function parseModelJson(raw: string): ModelOut {
  const s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  let o = tryParse(s);
  if (o === undefined) { const a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a >= 0 && b > a) o = tryParse(s.slice(a, b + 1)); }
  if (o === undefined && s.startsWith('{')) {
    // cut-off JSON: rescue the reply text if it is there, otherwise say nothing (the caller asks Boss to repeat)
    const m = /"say"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(s);
    let say = '';
    if (m) { try { say = JSON.parse(`"${m[1]}"`); } catch { say = m[1]; } }
    const sp = /"spoken"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(s);
    let spoken = '';
    if (sp) { try { spoken = JSON.parse(`"${sp[1]}"`); } catch { spoken = sp[1]; } }
    return { say: say.slice(0, 1500), spoken: spoken.slice(0, 1500), tool: null, remember: [], plan: '' };
  }
  if (o === undefined || !o || typeof o !== 'object' || Array.isArray(o)) {
    return { say: raw.trim().slice(0, 1500), spoken: '', tool: null, remember: [], plan: '' };
  }
  const tool = o.tool && typeof o.tool === 'object' && typeof o.tool.name === 'string'
    ? { name: o.tool.name as string, args: o.tool.args && typeof o.tool.args === 'object' ? (o.tool.args as Record<string, unknown>) : {} }
    : null;
  return {
    say: typeof o.say === 'string' ? o.say : '',
    spoken: typeof o.spoken === 'string' ? o.spoken.slice(0, 1500) : '',
    tool,
    remember: Array.isArray(o.remember) ? o.remember.filter((x: unknown): x is string => typeof x === 'string').slice(0, 3) : [],
    plan: typeof o.plan === 'string' ? o.plan.slice(0, 300) : '',
  };
}
