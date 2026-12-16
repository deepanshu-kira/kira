import type { Env } from '../types.ts';

// The resume PDF for auto apply, kept in D1 in chunks (no GitHub secret size limit).
const ensure = (env: Env) => env.DB.prepare('CREATE TABLE IF NOT EXISTS job_resume_file (part INTEGER PRIMARY KEY, b64 TEXT NOT NULL)').run();
const CHUNK = 900_000;

export async function saveResumeFile(env: Env, b64: string): Promise<void> {
  await ensure(env);
  const parts = b64.match(new RegExp(`.{1,${CHUNK}}`, 'gs')) ?? [];
  await env.DB.batch([env.DB.prepare('DELETE FROM job_resume_file'), ...parts.map((p, i) => env.DB.prepare('INSERT INTO job_resume_file(part,b64) VALUES(?,?)').bind(i, p))]);
}

export async function loadResumeFile(env: Env): Promise<string> {
  await ensure(env);
  const { results } = await env.DB.prepare('SELECT b64 FROM job_resume_file ORDER BY part').all<{ b64: string }>();
  return results.map((r) => r.b64).join('');
}
