export interface ModelOut {
  say: string;
  spoken: string;
  tool: { name: string; args: Record<string, unknown> } | null;
  remember: string[];
}

/** Model must answer JSON; if it does not, treat the raw text as the spoken reply (never crash). */
export function parseModelJson(raw: string): ModelOut {
  const s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    const o = JSON.parse(s);
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('not an object');
    const tool = o.tool && typeof o.tool === 'object' && typeof o.tool.name === 'string'
      ? { name: o.tool.name as string, args: o.tool.args && typeof o.tool.args === 'object' ? (o.tool.args as Record<string, unknown>) : {} }
      : null;
    return {
      say: typeof o.say === 'string' ? o.say : '',
      spoken: typeof o.spoken === 'string' ? o.spoken.slice(0, 1500) : '',
      tool,
      remember: Array.isArray(o.remember) ? o.remember.filter((x: unknown): x is string => typeof x === 'string').slice(0, 3) : [],
    };
  } catch {
    return { say: raw.trim().slice(0, 1500), spoken: '', tool: null, remember: [] };
  }
}
