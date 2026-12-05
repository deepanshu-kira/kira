import type { Env } from '../types.ts';
import { audit } from '../db.ts';
import { handleText } from '../brain/agent.ts';
import { claimDueAutomation } from './automations.ts';
import { proactive } from './notify.ts';

/**
 * Runs at most ONE due automation per tick. It goes through the normal agent but with readOnly: only L0 (read) tools work, so an
 * unattended run can never send, change or approve anything, even if a mail or web page it reads tries to tell it to.
 */
export async function runDueAutomation(env: Env, p: { day: string; dow: number; min: number }): Promise<boolean> {
  const a = await claimDueAutomation(env, p);
  if (!a) return false;
  try {
    const r = await handleText(env, 'auto', `Automation (apne-aap chal rahi hai: padh sakti ho, draft bana sakti ho; bhejne wala kaam sirf approval card banega): ${a.task}`, { unattended: true });
    await audit(env, 'automation_run', 'L0', 'ok', `id=${a.id}`);
    await proactive(env, 'automation', `🤖 Automation: ${a.task}\n\n${r.text}`, 'normal');
  } catch (e) {
    console.error('automation failed', a.id, String(e).slice(0, 200));
    await audit(env, 'automation_run', 'L0', 'error', String(e));
  }
  return true;
}
