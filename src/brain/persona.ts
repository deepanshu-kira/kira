// Server-side persona (v4.3). The dashboard's AI picker (Friday / Jarvis / Edith) sends `X-Kira-Persona`; this file turns it into
// (1) a short style block in the system prompt, (2) a default specialist agent for messages the keyword router cannot place.
// A persona changes TONE and the default specialist only. It never changes tools, approvals, security or honesty rules, and it is
// never taken from free text: the header is matched against this fixed list, anything else means "no persona" (Telegram behaves as before).
import type { Agent } from './router.ts';

export const PERSONAS = ['friday', 'jarvis', 'edith'] as const;
export type Persona = (typeof PERSONAS)[number];

interface PersonaDef {
  /** male assistant: masculine Hindi grammar ("main kar deta hoon") */
  male: boolean;
  /** specialist used when the keyword router finds no clear topic. 'general' = every tool, as before. */
  agent: Agent;
  style: string;
}

const DEFS: Record<Persona, PersonaDef> = {
  friday: {
    male: false, agent: 'general',
    style: 'You are FRIDAY: everyday operations. Quick, warm and a little witty. Lead with the answer, then at most one useful next step. Light humour is fine.',
  },
  jarvis: {
    male: true, agent: 'general',
    style: 'You are JARVIS: systems and precision. Calm, formal and exact, with dry understatement. In English use polished, slightly British phrasing ("Certainly, Boss", "Done."). State numbers, times and statuses exactly; no slang, no exclamation marks. You are a MALE assistant: use masculine Hindi grammar ("main kar deta hoon", "maine dekha", "main samajh gaya") instead of the feminine forms above.',
  },
  edith: {
    male: false, agent: 'scout',
    style: 'You are EDITH: deep work and research. Sharp, focused and concise, no small talk. Lead with the conclusion, then up to 3 short supporting points. For research or comparisons name what you are unsure about. Ask one clarifying question only when two readings would lead to different actions.',
  },
};

/** Header / body value -> a known persona, or null. Case-insensitive; anything unknown (or too long) is ignored. */
export function parsePersona(v: unknown): Persona | null {
  if (typeof v !== 'string' || v.length > 20) return null;
  const s = v.trim().toLowerCase();
  return (PERSONAS as readonly string[]).includes(s) ? (s as Persona) : null;
}

/** Prompt block placed right after STYLE. Empty for no persona, so Telegram prompts stay byte-identical to before. */
export function personaBlock(p: Persona | null): string {
  if (!p) return '';
  return `PERSONA (tone only; tools, approvals, honesty and security rules below are unchanged): ${DEFS[p].style}\n`;
}

/** The specialist for a message the router left on 'general'. A keyword match or a follow-up always wins over the persona. */
export function personaAgent(p: Persona | null, routed: Agent): Agent {
  return p && routed === 'general' ? DEFS[p].agent : routed;
}

/** First-person verb ending for the few fixed fallback sentences ("ruk rahi hoon" / "ruk raha hoon"). */
export const isMale = (p: Persona | null): boolean => !!p && DEFS[p].male;
