import type { Env } from '../types.ts';
import { getUsage } from '../db.ts';
import { ytSearchUsed, ytUnitsUsed, ytUploadUsed, searchCap, uploadCap } from '../google/ytquota.ts';
import { isConnected, writeEnabled } from '../google/client.ts';
import { istParts } from '../friday/schedule.ts';
import { LIVE_DAILY_CAP } from './live.ts';

const FACTS_MAX = 4000;
const YT_QUOTA = 10_000;

/** Health and free-quota monitor. Reads only KIRA's own database: it makes no network calls, so it is safe to run often. */
export async function healthReport(env: Env, now = Date.now()): Promise<{ lines: string[]; problems: string[] }> {
  const lines: string[] = [], problems: string[] = [];
  const day = istParts(now).day;
  const one = async <T>(sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).first<T>();

  const g = await isConnected(env);
  lines.push(`Google: ${g ? ((await writeEnabled(env)) ? 'connected (padhna + likhna)' : 'connected (sirf padhna)') : 'NAHI jura'}`);
  if (!g) problems.push('Google connect nahi hai. KIRA app > Settings > Google jodo');

  const [gem, groq, live] = await Promise.all(['gemini', 'groq', 'live_tokens'].map((p) => getUsage(env, p)));
  const [yt, ytSearch, ytUpload] = await Promise.all([ytUnitsUsed(env), ytSearchUsed(env), ytUploadUsed(env)]);
  const gcap = Number(env.AI_DAILY_CAP) || 800, qcap = Number(env.GROQ_DAILY_CAP) || 1000;
  lines.push(`Aaj: Gemini ${gem}/${gcap} | Groq ${groq}/${qcap} | Live ${live}/${LIVE_DAILY_CAP} | YouTube quota ${yt}/${YT_QUOTA} (search ${ytSearch}/${searchCap(env)}, upload ${ytUpload}/${uploadCap(env)})`);
  if (ytSearch >= searchCap(env) * 0.8) problems.push(`YouTube search limit ${Math.round((ytSearch / searchCap(env)) * 100)}% khatam.`);
  if (ytUpload >= uploadCap(env) * 0.8) problems.push(`YouTube upload limit ${Math.round((ytUpload / uploadCap(env)) * 100)}% khatam.`);
  if (gem >= gcap * 0.8) problems.push(`Gemini ki aaj ki limit ${Math.round((gem / gcap) * 100)}% khatam.`);
  if (groq >= qcap * 0.8) problems.push(`Groq ki aaj ki limit ${Math.round((groq / qcap) * 100)}% khatam.`);
  if (yt >= YT_QUOTA * 0.8) problems.push(`YouTube quota ${Math.round((yt / YT_QUOTA) * 100)}% khatam.`);

  const failed = (await env.DB.prepare("SELECT job FROM job_runs WHERE day=? AND status='failed'").bind(day).all<{ job: string }>()).results;
  if (failed.length) problems.push(`Aaj ye jobs fail hui: ${failed.map((f) => f.job).join(', ')}`);

  const nf = (await one<{ n: number }>('SELECT COUNT(*) n FROM facts'))?.n ?? 0;
  lines.push(`Yaadein: ${nf}/${FACTS_MAX}`);
  if (nf >= FACTS_MAX * 0.9) problems.push('Yaadein lagbhag full hain. Dashboard se purani mita do.');

  const errs = (await env.DB.prepare("SELECT tool, COUNT(*) n FROM audit WHERE ts>? AND status IN ('error','approved-error') GROUP BY tool ORDER BY n DESC LIMIT 3").bind(now - 86_400_000).all<{ tool: string; n: number }>()).results;
  if (errs.length) problems.push(`Pichhle 24 ghante ke errors: ${errs.map((e) => `${e.tool} x${e.n}`).join(', ')}`);

  const lastBackup = (await one<{ t: number | null }>("SELECT MAX(ts) t FROM audit WHERE tool='backup' AND status='ok'"))?.t ?? 0;
  lines.push(`Aakhri backup: ${lastBackup ? `${Math.floor((now - lastBackup) / 86_400_000)} din pehle` : 'abhi tak nahi'}`);
  if (nf >= 20 && now - lastBackup > 9 * 86_400_000) problems.push('Backup 9 din se purana hai ya hua hi nahi. App Settings se Backup lo');

  const dev = (await one<{ n: number }>('SELECT COUNT(*) n FROM devices WHERE revoked=0'))?.n ?? 0;
  const push = (await one<{ n: number }>('SELECT COUNT(*) n FROM device_push p JOIN devices d ON d.token_hash=p.token_hash WHERE d.revoked=0'))?.n ?? 0;
  lines.push(`Devices: ${dev} (push token: ${push}) | FCM secret: ${env.FCM_SERVICE_ACCOUNT ? 'set' : 'nahi'}`);
  if (dev > 0 && push === 0 && env.FCM_SERVICE_ACCOUNT) problems.push('Phone jura hai par push token nahi mila. App ek baar kholo.');

  const pend = (await one<{ n: number }>("SELECT COUNT(*) n FROM pending_actions WHERE status='pending' AND expires_at>?", now))?.n ?? 0;
  lines.push(`Pending approvals: ${pend}`);
  return { lines, problems };
}
