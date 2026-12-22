import type { Env } from '../types.ts';
import { audit, setSetting } from '../db.ts';
import { fmt12 } from '../lib/time.ts';
import { istParts } from '../friday/schedule.ts';
import { ToolRefusal } from '../tools/errors.ts';
import { friendlyError } from '../tools/errors.ts';
import { igStatus } from './client.ts';
import { autogenOn } from './autogen.ts';
import { DAY_NAMES, dailyView, postOneNow, setAutogen, setBrand, setDailyCounts, setDailyOn, setDailyTimes, setDays, setFooter, setPause, setSite, skipToday, stockText } from './daily.ts';
import { addPoolUrl, deletePool, listPool } from './pool.ts';

// v5.18 Telegram commands for the daily Instagram autopilot. Typed by Boss himself (handleUpdate only accepts his chat), plain code, no AI.
// The AI can not run these: they are answered before any model sees the text, and they are not tools.

export const IGDAILY_HELP = `Roz ka Instagram autopilot (2 photo + 1 reel, apne-aap, bina poochhe):
/igdaily - haal (ON/OFF, aaj ka plan, pool)
/igdaily on | off - chalu / band (ON karne par KIRA khud post karti hai, Boss ka apna switch)
/igdaily photos 2 - roz kitni photo (0 se 4)   |   /igdaily reels 4 - roz kitni reel (0 se 5)
/igdaily times photo 12:30, 9pm - photo ke samay (IST)   |   /igdaily times reel 7:30pm   |   "default" likho to wapas apne-aap wale samay
/igdaily now photo | reel - abhi ek extra post
/igdaily auto on | off - photo/reel KIRA khud banaye (default ON, tumhe kuch bhejna nahi)
/igdaily pause 24 - 24 ghante ruko (1 se 336 ghante)   |   /igdaily resume - phir chalao
/igdaily days mon,wed,fri - sirf in dinon post ("all" = roz)   |   /igdaily skip today - aaj ki bachi posts chhodo
/igdaily footer <text> - har caption ke neeche ye line ("off" = hatao)
/igdaily brand <text> - page/website ke baare mein apne shabd (caption isi se likhi jati hai)   |   /igdaily site <https link> - website ka live link
/igpool - pool mein kya kya pada hai   |   /igpool add <https link .jpg/.mp4> <note> - link se jodo   |   /igpool del <id>
/igin on | off - photo bhejte waqt "ig" likhna zaroori nahi (1 ghante ke liye)
Pool mein jodne ke liye: video seedha bhejo. Photo ke caption mein "ig" likho, uske aage post ka topic bhi likh sakte ho ("ig website ka naya design").`;

const timeLine = (a: string[]): string => a.map((t) => fmt12(Number(t.slice(0, 2)) * 60 + Number(t.slice(3)))).join(', ') || '-';

export async function igDailyStatus(env: Env, now = Date.now()): Promise<string> {
  const v = await dailyView(env, now);
  const lines = [
    `Roz ka Instagram autopilot: ${v.on ? 'ON' : 'OFF'}`,
    `Roz: ${v.photos} photo (${timeLine(v.photoTimes)} IST) + ${v.reels} reel (${timeLine(v.reelTimes)} IST). Samay mein thoda (±8 minute) farak rehta hai.`,
    await stockText(env),
    `Photo/reel KIRA khud banati hai (GitHub pipeline): ${(await autogenOn(env)) ? 'ON' : 'OFF'}`,
    v.days.length < 7 ? `Sirf in dinon: ${v.days.map((d) => DAY_NAMES[d]).join(', ')}` : '',
    v.paused_until ? `ROKA HUA hai: ${new Date(v.paused_until).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })} tak (/igdaily resume)` : '',
    v.footer ? `Har caption ke neeche: ${v.footer}` : '',
  ].filter(Boolean);
  if (v.today.length || v.upcoming.length) {
    lines.push('', 'Aaj:');
    for (const t of v.today) lines.push(`- ${fmt12(istParts(t.run_at).min)} ${t.kind === 'reel' ? 'reel' : 'photo'}: ${t.status}${t.post_id ? ` (post #${t.post_id})` : ''}${t.note ? ` | ${t.note}` : ''}`);
    for (const u of v.upcoming) lines.push(`- ${fmt12(istParts(u.run_at).min)} ${u.kind === 'reel' ? 'reel' : 'photo'}: baaki`);
  }
  if (!v.on) lines.push('', 'Chalu karne ke liye: /igdaily on');
  return lines.join('\n');
}

export async function igDailyCommand(env: Env, raw: string): Promise<string | null> {
  const t = raw.trim();
  let m = /^\/igin(?:@\w+)?(?:\s+(on|off))?$/i.exec(t);
  if (m) {
    const on = (m[1] ?? 'on').toLowerCase() === 'on';
    await setSetting(env, 'ig_inbox_until', on ? String(Date.now() + 3_600_000) : '0');
    return on ? 'Theek hai. Agle 1 ghante tak jo bhi photo/video bhejoge wo Instagram pool mein jayegi (caption mein "ig" likhna zaroori nahi). Bill ki photo ke liye /igin off.' : 'Inbox mode band.';
  }
  m = /^\/igpool(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(t);
  if (m) {
    const rest = (m[1] ?? '').trim();
    const [sub = '', ...args] = rest.split(/\s+/);
    try {
      if (sub.toLowerCase() === 'add') {
        const r = await addPoolUrl(env, args[0] ?? '', args.slice(1).join(' '));
        return `${r.kind === 'video' ? 'Reel' : 'Photo'} pool mein jud gayi (#${r.id}).\n${await stockText(env)}`;
      }
      if (sub.toLowerCase() === 'del') {
        const id = Number(args[0]);
        return Number.isSafeInteger(id) && (await deletePool(env, id)) ? `#${id} pool se hata diya.` : 'Is id ki koi waiting photo/reel nahi mili (/igpool dekho).';
      }
      const items = await listPool(env, 'new', 30);
      return `${await stockText(env)}\n${items.length ? '\n' + items.map((i) => `#${i.id} ${i.kind === 'video' ? 'reel' : 'photo'}${i.note ? ': ' + i.note.slice(0, 60) : ''}`).join('\n') : '\nPool khali hai. Video seedha bhejo, photo ke caption mein "ig" likho.'}`;
    } catch (e) { return e instanceof ToolRefusal ? e.message : String((e as Error).message ?? e).slice(0, 200); }
  }
  m = /^\/igdaily(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(t);
  if (!m) return null;
  const rest = (m[1] ?? '').trim();
  const [sub = '', ...args] = rest.split(/\s+/);
  const word = sub.toLowerCase();
  try {
    if (!word || word === 'status') return await igDailyStatus(env);
    if (word === 'help') return IGDAILY_HELP;
    if (word === 'on') {
      if (!(await igStatus(env)).connected) return 'Pehle Instagram jodo (dashboard > Instagram ya /connect_instagram), phir /igdaily on.';
      await setDailyOn(env, true);
      return `Chalu. Ab roz bina poochhe post hogi.\n${await igDailyStatus(env)}\n\nAaj ke jo samay beet chuke hain unki post nahi hogi, kal se poora plan.`;
    }
    if (word === 'off') { await setDailyOn(env, false); return 'Band. Jo posts pehle se line mein hain wo apne samay par jayengi; rokni ho to dashboard > Instagram > Queue mein Cancel.'; }
    if (word === 'photos' || word === 'reels') {
      const n = Number(args[0]);
      if (!Number.isInteger(n) || n < 0 || n > (word === 'photos' ? 4 : 5)) return `Roz ${word === 'photos' ? 'photo' : 'reel'} 0 se ${word === 'photos' ? 4 : 5} tak rakh sakte ho. Jaise: /igdaily ${word} ${word === 'photos' ? 2 : 1}`;
      await setDailyCounts(env, word === 'photos' ? n : undefined, word === 'reels' ? n : undefined);
      return `Theek hai: roz ${n} ${word === 'photos' ? 'photo' : 'reel'}.\n${await igDailyStatus(env)}`;
    }
    if (word === 'times') {
      const which = (args[0] ?? '').toLowerCase();
      if (which !== 'photo' && which !== 'reel') return 'Aise likho: /igdaily times photo 12:30, 9pm   ya   /igdaily times reel 7:30pm';
      const val = args.slice(1).join(' ');
      await setDailyTimes(env, which, /^default$/i.test(val) ? '' : val);
      return `Samay badal diye.\n${await igDailyStatus(env)}`;
    }
    if (word === 'now') {
      const which = (args[0] ?? '').toLowerCase();
      if (which !== 'photo' && which !== 'reel') return 'Aise likho: /igdaily now photo   ya   /igdaily now reel';
      if (!(await igStatus(env)).connected) return 'Instagram jodi nahi hai.';
      await audit(env, 'instagram_daily', 'L2', 'now', 'Boss ne khud kaha');
      return await postOneNow(env, which === 'reel' ? 'reel' : 'image');
    }
    if (word === 'auto') {
      const on = (args[0] ?? '').toLowerCase();
      if (on !== 'on' && on !== 'off') return 'Aise likho: /igdaily auto on   ya   /igdaily auto off (photo/reel khud banana)';
      await setAutogen(env, on === 'on');
      return on === 'on' ? 'Theek hai: photo aur reels KIRA khud banayegi, tumhe kuch bhejna nahi. Tum chaho to apni photo/video bhi bhej sakte ho, wo pehle jayengi.' : 'Khud banana band. Ab sirf tumhari bheji photo/reels post hongi.';
    }
    if (word === 'pause') {
      const h = Number(args[0] ?? 24);
      if (!Number.isFinite(h) || h < 1 || h > 336) return 'Aise likho: /igdaily pause 24 (1 se 336 ghante).';
      await setPause(env, h);
      return `Theek hai, ${h} ghante tak koi nayi post nahi banegi. Jo pehle se line mein hain wo jayengi (rokni ho to Queue mein Cancel).\n${await igDailyStatus(env)}`;
    }
    if (word === 'resume') { await setPause(env, 0); return `Phir chalu.\n${await igDailyStatus(env)}`; }
    if (word === 'days') {
      const raw = args.join(' ');
      const d = await setDays(env, /^all$/i.test(raw) || !raw ? '' : raw);
      return d.length === 7 ? 'Ab roz post hogi.' : `Ab sirf in dinon post hogi: ${d.map((x) => DAY_NAMES[x]).join(', ')}.`;
    }
    if (word === 'skip') {
      if ((args[0] ?? '').toLowerCase() !== 'today') return 'Aise likho: /igdaily skip today';
      const n = await skipToday(env);
      return n ? `Aaj ki ${n} baaki post chhod di. Kal se phir.` : 'Aaj ke liye kuch baaki nahi tha.';
    }
    if (word === 'footer') {
      const text = rest.slice(6).trim();
      if (/^off$/i.test(text) || !text) { await setFooter(env, ''); return 'Footer hata diya.'; }
      return `Footer save: "${await setFooter(env, text)}" (har autopilot caption mein hashtag se pehle jodi jayegi).`;
    }
    if (word === 'brand') { await setBrand(env, rest.slice(5).trim()); return rest.slice(5).trim() ? 'Brand ka text save ho gaya. Ab captions isi se likhi jayengi.' : 'Brand text hata diya, Scaleara wala default use hoga.'; }
    if (word === 'site') { await setSite(env, args[0] ?? ''); return args[0] ? 'Website link save ho gaya. KIRA roz ek baar usse padhkar captions mein uska use karegi.' : 'Website link hata diya.'; }
    return IGDAILY_HELP;
  } catch (e) { return e instanceof ToolRefusal ? e.message : friendlyError(e) ?? String((e as Error).message ?? e).slice(0, 200); }
}
