import type { Env } from '../types.ts';
import { dispatchConfigured } from '../shorts/dispatch.ts';

// Starts the "Job finder" GitHub workflow from the dashboard (the search runs on GitHub, not in the Worker).
/** Never throws. Returns a plain sentence Boss can read. */
export async function triggerJobFinder(env: Env): Promise<{ ok: boolean; message: string }> {
  if (!dispatchConfigured(env)) return { ok: false, message: 'GITHUB_TOKEN aur GITHUB_REPO (owner/repo) Worker secrets set karo, tab yeh button chalega.' };
  try {
    const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/jobs.yml/dispatches`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json', 'user-agent': 'kira' },
      body: JSON.stringify({ ref: env.GITHUB_REF || 'main' }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return { ok: true, message: 'Job finder shuru ho gaya. Kuch minute baad page refresh karo.' };
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'GitHub ne token mana kar diya. "Actions: Read and write" permission chahiye.' };
    if (res.status === 404) return { ok: false, message: 'jobs.yml ya repo nahi mila. GITHUB_REPO check karo.' };
    return { ok: false, message: `GitHub ne ${res.status} diya. GITHUB_REF (branch) check karo ya thodi der baad try karo.` };
  } catch {
    return { ok: false, message: 'GitHub tak pahunch nahi paayi. Thodi der baad try karo.' };
  }
}
