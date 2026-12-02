import type { Tool } from '../tools/registry.ts';

/**
 * EXAMPLE SKILL: copy this file to add your own. One file = one tool. Rules (checked when KIRA starts):
 * name starts with "skill_", level is L0 (reads/computes only) or L1 (drafts text only), no duplicate names.
 * A skill cannot send, delete or change anything outside KIRA. Anything bigger must be a normal tool with approval (L2).
 */
export const coinFlip: Tool = {
  name: 'skill_coin_flip', level: 'L0', description: 'Flip a coin (heads or tails). Use only when Boss asks for a coin flip.', schema: {},
  run: async () => (crypto.getRandomValues(new Uint8Array(1))[0] % 2 === 0 ? 'Sikka: Heads (chit).' : 'Sikka: Tails (pat).'),
};
