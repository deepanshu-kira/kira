export const AGENTS = ['general', 'mail', 'stock', 'tube', 'phone', 'scout'] as const;
export type Agent = (typeof AGENTS)[number];

/**
 * Phase 1: one general agent (no AI call spent on routing).
 * Phase 11 replaces this with a Flash-Lite router and per-agent tool lists.
 */
export function routeAgent(_text: string): Agent {
  return 'general';
}
