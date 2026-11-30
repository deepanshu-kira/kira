export type ArgSchema = Record<string, { type: 'string' | 'number'; required?: boolean; maxLen?: number }>;
export type Validated = { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

/** Tiny validator: checks types, required keys, length; drops unknown keys. */
export function validateArgs(schema: ArgSchema, args: unknown): Validated {
  const input = args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const [key, rule] of Object.entries(schema)) {
    let v = input[key];
    if (v === undefined || v === null || v === '') {
      if (rule.required) return { ok: false, error: `'${key}' zaroori hai` };
      continue;
    }
    if (rule.type === 'number') {
      const n = typeof v === 'string' ? Number(v) : v;
      if (typeof n !== 'number' || !Number.isFinite(n)) return { ok: false, error: `'${key}' number hona chahiye` };
      v = n;
    } else {
      if (typeof v !== 'string') return { ok: false, error: `'${key}' text hona chahiye` };
      if (v.length > (rule.maxLen ?? 500)) return { ok: false, error: `'${key}' bahut lamba hai` };
    }
    out[key] = v;
  }
  return { ok: true, value: out };
}
