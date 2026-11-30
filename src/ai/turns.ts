export interface ChatMsg { role: 'user' | 'assistant'; content: string }

/** Gemini/Groq want alternating turns that start with 'user'. Merge same-role runs, drop empties. */
export function mergeTurns(msgs: ChatMsg[]): ChatMsg[] {
  const out: ChatMsg[] = [];
  for (const m of msgs) {
    if (!m.content.trim()) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += '\n\n' + m.content;
    else out.push({ role: m.role, content: m.content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}
