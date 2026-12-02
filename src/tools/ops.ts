import type { Tool } from './registry.ts';
import { healthReport } from '../app/health.ts';

export const opsTools: Tool[] = [
  {
    name: 'health_report', level: 'L0', description: 'KIRA system health: broken connections, free quota left, failed jobs, recent errors.', schema: {},
    run: async (env) => { const h = await healthReport(env); return [...h.lines, ...(h.problems.length ? ['', ...h.problems.map((p) => `⚠ ${p}`)] : ['', 'Sab theek lag raha hai.'])].join('\n'); },
  },
];
