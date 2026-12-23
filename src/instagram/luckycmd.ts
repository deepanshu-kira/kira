import type { Env } from '../types.ts';
import { audit, isStopped } from '../db.ts';
import { friendlyError } from '../tools/errors.ts';
import { IgNotConnected, igStatus } from './client.ts';
import { ldReady, luckyMakeCard, luckyMakeReel, luckyNow, luckyRedraw, luckySetReel, luckyStatusText, setLuckyOn } from './luckydraw.ts';

// v5.24 Telegram commands for the weekly lucky draw. Typed by Boss himself (handleUpdate only accepts his chat), plain code, no AI. Not tools.
export const LUCKY_HELP = `Hafte ka FREE demo lucky draw (website scaleara.in/lucky-draw):
/lucky - haal (entry, kitne comments verify, winner)
/lucky on | off - apne-aap draw (closing ke baad KIRA comments check karke ek winner chunti hai aur website par dikha deti hai)
/lucky now - jo draw band ho chuka use abhi chalao
/lucky redraw - winner valid nahi to naya winner
/lucky reel <instagram link> - is hafte ki lucky draw reel ka link
/lucky reel banao - lucky draw ki reel banao (tumhare dekhne ke baad hi post hoti hai)   |   /lucky card - winner ka announcement photo banao`;

export async function luckyCommand(env: Env, raw: string): Promise<string | null> {
  const m = /^\/lucky(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(raw.trim());
  if (!m) return null;
  const arg = (m[1] ?? '').trim(), low = arg.toLowerCase();
  try {
    if (!arg) return await luckyStatusText(env);
    if (low === 'help') return LUCKY_HELP;
    if (low === 'on' || low === 'off') {
      if (low === 'on') {
        if (await isStopped(env)) return 'STOP mode on hai.';
        if (!ldReady(env)) return 'Pehle SCALEARA_KEY secret set karo (docs/LUCKY_DRAW.md).';
        if (!(await igStatus(env)).connected) return friendlyError(new IgNotConnected());
      }
      await setLuckyOn(env, low === 'on');
      await audit(env, 'instagram_lucky', 'L2', low, 'Boss ka /lucky switch');
      return low === 'on' ? 'Lucky draw automation ON. Closing ke baad KIRA comments check karke winner chunegi.' : 'Lucky draw automation OFF. Website par entry chalti rahegi, par KIRA winner nahi chunegi (website admin se kar sakte ho).';
    }
    if (low === 'now') return await luckyNow(env);
    if (low === 'redraw') return await luckyRedraw(env);
    if (low === 'reel banao' || low === 'reel bana') { const r = await luckyMakeReel(env); return r.message; }
    if (low === 'card') { const r = await luckyMakeCard(env); return r.message; }
    if (low.startsWith('reel ')) return await luckySetReel(env, arg.slice(5).trim());
    return LUCKY_HELP;
  } catch (e) { return String((e as Error).message ?? e).slice(0, 300); }
}
