import type { Tool } from '../tools/registry.ts';
import { coinFlip } from './coin_flip.ts';

/** Safety gate for plug-in skills. Throws at startup (and in tests) if a skill breaks the rules. */
export function checkSkills(list: Tool[]): Tool[] {
  const seen = new Set<string>();
  for (const t of list) {
    if (!/^skill_[a-z0-9_]{1,40}$/.test(t.name)) throw new Error(`skill "${t.name}": name must look like skill_something`);
    if (t.level !== 'L0' && t.level !== 'L1') throw new Error(`skill "${t.name}": only L0 (read) or L1 (draft) allowed`);
    if (seen.has(t.name)) throw new Error(`skill "${t.name}": duplicate name`);
    seen.add(t.name);
  }
  return list;
}

// To add a skill: create src/skills/<name>.ts, import it here and add it to this list.
export const skillTools: Tool[] = checkSkills([coinFlip]);
