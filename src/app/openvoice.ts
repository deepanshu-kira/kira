// Boss's own switches (owner-only commands, stored in D1 settings). Both default to ON because Boss asked for voice to reach everything.
//   voice_open    ON: a locked phone no longer blocks read/draft tools (portfolio, mail, calendar ...). Approvals for sending/changing things still need the unlocked phone.
//   portfolio_ai  ON: the REAL portfolio may be read by AI tools (run_command) and so reaches the AI provider that writes the answer. Direct voice intents never send it to any AI.
import type { Env } from '../types.ts';
import { audit, getSetting, setSetting } from '../db.ts';

export type Flag = 'voice_open' | 'portfolio_ai';
const FLAGS: Flag[] = ['voice_open', 'portfolio_ai'];

export async function flagOn(env: Env, f: Flag): Promise<boolean> {
  return (await getSetting(env, f)) !== '0'; // default ON
}

export async function flagStatus(env: Env): Promise<string> {
  const a = (await flagOn(env, 'voice_open')) ? 'ON' : 'OFF';
  const b = (await flagOn(env, 'portfolio_ai')) ? 'ON' : 'OFF';
  return `Voice open (lock screen par bhi kaam): ${a}\nPortfolio AI ko dikhana: ${b}\n\n/voice_open on|off\n/portfolio_ai on|off`;
}

/** Handles /voice_open, /portfolio_ai and /access. Returns null for any other text. */
export async function flagCommand(env: Env, text: string): Promise<string | null> {
  const [cmd, arg] = text.trim().split(/\s+/);
  const name = cmd?.toLowerCase().replace(/^\//, '').replace(/@\w+$/, '');
  if (name === 'access') return flagStatus(env);
  if (!FLAGS.includes(name as Flag)) return null;
  if (arg !== 'on' && arg !== 'off') return flagStatus(env);
  await setSetting(env, name, arg === 'on' ? '1' : '0');
  await audit(env, 'flag', 'L3', arg, name);
  return `${name} ab ${arg.toUpperCase()} hai.`;
}
