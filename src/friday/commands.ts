import type { Env } from '../types.ts';
import { getSetting, setSetting, audit } from '../db.ts';
import { formatISTShort } from '../lib/time.ts';
import { BRIEFS } from './briefs.ts';
import { describeQuiet, getQuiet } from './notify.ts';
import { addRule, activeRules, deleteRule, parseRuleCommand, ruleText } from './rules.ts';
import { BRIEF_NAMES, JOBS, effectiveSlot, fmtHHMM, istParts, parseHHMM } from './schedule.ts';
import { fmt12 } from '../lib/time.ts';
import { holidayWarning } from './holidays.ts';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (s: string) => DAY_RE.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

async function status(env: Env): Promise<string> {
  const p = istParts();
  const lines: string[] = ['FRIDAY (apne-aap kaam, bina AI ke)'];
  const { results: runs } = await env.DB.prepare('SELECT job,status FROM job_runs WHERE day=?').bind(p.day).all<{ job: string; status: string }>();
  for (const j of JOBS.filter((x) => !x.hidden)) {
    const slot = effectiveSlot(await getSetting(env, `job_${j.name}`), j.slot);
    const r = runs.find((x) => x.job === j.name);
    lines.push(`${j.name}: ${slot === null ? 'OFF' : fmt12(slot) + ' IST'}${j.tradingOnly ? ' (sirf trading din)' : ''} - ${r ? `aaj ${r.status}` : 'aaj baaki'}`);
  }
  for (const k of ['mail', 'rules']) lines.push(`${k}: ${(await getSetting(env, `job_${k}`)) === 'off' ? 'OFF' : 'ON'}`);
  const rc = (await activeRules(env)).length;
  const held = await env.DB.prepare('SELECT COUNT(*) AS n FROM held').first<{ n: number }>();
  const hol = await env.DB.prepare('SELECT 1 AS x FROM market_holidays WHERE day=?').bind(p.day).first();
  lines.push(`Rules active: ${rc} | quiet hours: ${describeQuiet(await getQuiet(env))} | ruki hui: ${held?.n ?? 0}`);
  lines.push(`Aaj: ${hol ? 'market holiday' : p.dow >= 1 && p.dow <= 5 ? 'trading din' : 'weekend'} | REAL portfolio brief mein: ${(await getSetting(env, 'brief_real')) === '1' ? 'ON' : 'OFF'}`);
  const hw = await holidayWarning(env, p.day);
  if (hw) lines.push(hw);
  lines.push('Badlo: /friday morning 8:45am | /friday open off | /friday mail off | /quiet 11pm 7am | /brief night');
  return lines.join('\n');
}

/** Telegram commands for FRIDAY. Returns a reply, or null if the text is not a FRIDAY command. No AI involved. */
export async function fridayCommand(env: Env, text: string): Promise<string | null> {
  const [cmd, ...a] = text.trim().split(/\s+/);

  if (cmd === '/friday') {
    if (!a.length) return status(env);
    const [what, val] = [a[0].toLowerCase(), (a[1] ?? '').toLowerCase()];
    const jobNames = [...BRIEF_NAMES, 'mail', 'rules', 'ytlab', 'ytidea'] as string[];
    if (!jobNames.includes(what)) return `Ye naam nahi pehchana. Options: ${jobNames.join(', ')}`;
    const isBrief = (BRIEF_NAMES as readonly string[]).includes(what) || what === 'ytlab' || what === 'ytidea';
    if (val === 'on') { await setSetting(env, `job_${what}`, ''); await audit(env, 'friday_config', 'L3', 'ok', `${what} on`); return `${what} ON (default time).`; }
    if (val === 'off') { await setSetting(env, `job_${what}`, 'off'); await audit(env, 'friday_config', 'L3', 'ok', `${what} off`); return `${what} OFF.`; }
    if (isBrief && parseHHMM(val) !== null) { const m = parseHHMM(val) as number; await setSetting(env, `job_${what}`, fmtHHMM(m)); await audit(env, 'friday_config', 'L3', 'ok', `${what} ${fmtHHMM(m)}`); return `${what} ab ${fmt12(m)} IST par aayegi.`; }
    return isBrief ? `Aise likho: /friday ${what} 8:45am  ya  /friday ${what} off|on` : `Aise likho: /friday ${what} off|on`;
  }

  if (cmd === '/brief') {
    const name = (a[0] ?? '').toLowerCase() as keyof typeof BRIEFS;
    if (!BRIEFS[name]) return `Aise likho: /brief ${BRIEF_NAMES.join('|')}`;
    return BRIEFS[name](env);
  }

  if (cmd === '/brief_real') {
    const v = (a[0] ?? '').toLowerCase();
    if (v !== 'on' && v !== 'off') return `REAL portfolio market brief mein: ${(await getSetting(env, 'brief_real')) === '1' ? 'ON' : 'OFF'}. /brief_real on|off. (ON karne par REAL aankde apne-aap Telegram chat mein aayenge, jahan unki history rehti hai. AI ko ye kabhi nahi jaate.)`;
    await setSetting(env, 'brief_real', v === 'on' ? '1' : '0'); await audit(env, 'friday_config', 'L3', 'ok', `brief_real ${v}`);
    return `REAL portfolio brief mein ab ${v.toUpperCase()}. (Router chahiye: KIRA_READ_KEY.)`;
  }

  if (cmd === '/quiet') {
    if (!a.length) return `Quiet hours: ${describeQuiet(await getQuiet(env))}. Is dauran briefs/alerts ruk jaate hain aur baad mein ek digest aata hai. Reminder tab bhi bajta hai, Stockky push bina awaaz ke aata hai.\nBadlo: /quiet 11pm 7am | /quiet off`;
    if (a[0].toLowerCase() === 'off') { await setSetting(env, 'quiet_start', 'off'); await audit(env, 'friday_config', 'L3', 'ok', 'quiet off'); return 'Quiet hours band.'; }
    const s = parseHHMM(a[0] ?? ''), e = parseHHMM(a[1] ?? '');
    if (s === null || e === null || s === e) return 'Aise likho: /quiet 11pm 7am (ya 23:00 07:00)';
    await setSetting(env, 'quiet_start', fmtHHMM(s)); await setSetting(env, 'quiet_end', fmtHHMM(e)); await audit(env, 'friday_config', 'L3', 'ok', `quiet ${fmtHHMM(s)}-${fmtHHMM(e)}`);
    return `Quiet hours ${fmt12(s)} se ${fmt12(e)} IST.`;
  }

  if (cmd === '/rules') {
    const rules = await activeRules(env);
    return rules.length ? rules.map((r) => `#${r.id} ${ruleText(r)}${r.once ? ' (ek baar)' : ' (roz)'}`).join('\n') + '\nHatane ke liye: /rule_del <id>' : 'Koi rule nahi. Jaise: /rule fall 3  (watchlist ka koi stock 3% gire to batana)';
  }
  if (cmd === '/rule') {
    const p = parseRuleCommand(a);
    if (!p.ok) return p.error;
    const r = await addRule(env, p.rule);
    if ('error' in r) return r.error;
    await audit(env, 'add_rule', 'L3', 'ok', `id=${r.id}`);
    return `Rule #${r.id} laga diya: ${ruleText(p.rule)}.\nBhav 5 minute mein check hote hain (Mon-Fri 9:15 AM - 3:30 PM, holiday chhodkar).`;
  }
  if (cmd === '/rule_del') {
    const id = Number(a[0]);
    if (!Number.isInteger(id)) return 'Aise likho: /rule_del 3';
    const ok = await deleteRule(env, id);
    await audit(env, 'delete_rule', 'L3', ok ? 'ok' : 'missing', `id=${id}`);
    return ok ? `Rule #${id} hata diya.` : 'Ye rule nahi mila.';
  }

  if (cmd === '/holiday') {
    const sub = (a[0] ?? '').toLowerCase();
    if (sub === 'sync') {
      const { syncHolidays, fmtSync } = await import('./holidaysync.ts');
      const flags = a.slice(1).map((x) => x.toLowerCase());
      return fmtSync(await syncHolidays(env, { apply: flags.includes('apply'), force: flags.includes('force') }));
    }
    if (sub === 'add' || sub === 'del') {
      const day = a[1] ?? '';
      if (!validDay(day)) return `Aise likho: /holiday ${sub} 2026-12-25${sub === 'add' ? ' Christmas' : ''}`;
      if (sub === 'add') {
        await env.DB.prepare('INSERT OR REPLACE INTO market_holidays(day,name) VALUES(?,?)').bind(day, a.slice(2).join(' ').slice(0, 40)).run();
        await setSetting(env, `holiday_src_${day.slice(0, 4)}`, 'manual'); // Boss's own list: the web sync never overwrites it
      }
      else await env.DB.prepare('DELETE FROM market_holidays WHERE day=?').bind(day).run();
      await audit(env, 'friday_config', 'L3', 'ok', `holiday ${sub} ${day}`);
      return `Holiday ${sub === 'add' ? 'joda' : 'hataya'}: ${day}`;
    }
    const { results } = await env.DB.prepare('SELECT day,name FROM market_holidays WHERE day>=? ORDER BY day LIMIT 20').bind(istParts().day).all<{ day: string; name: string }>();
    return (results.length ? 'Aane wale market holidays:\n' + results.map((r) => `${r.day} ${r.name}`).join('\n') : 'Aage koi holiday saved nahi.') +
      '\nNayi list internet se laane ke liye bolo "holiday list update karo" (/holiday sync). Saved na ho to market-hours rules/briefs us din bhi chalenge. (tentative) wale din andaaza hain, official list aate hi sudhar jayenge.';
  }

  if (cmd === '/reminders') {
    const { results } = await env.DB.prepare('SELECT id,text,due_at FROM reminders WHERE done=0 ORDER BY due_at LIMIT 15').all<{ id: number; text: string; due_at: number }>();
    return results.length ? results.map((r) => `#${r.id} ${formatISTShort(r.due_at)} - ${r.text}`).join('\n') + '\nHatane ke liye: /reminder_del <id>' : 'Koi reminder pending nahi.';
  }
  if (cmd === '/reminder_del') {
    const id = Number(a[0]);
    if (!Number.isInteger(id)) return 'Aise likho: /reminder_del 3';
    const r = await env.DB.prepare('UPDATE reminders SET done=1 WHERE id=? AND done=0').bind(id).run();
    await audit(env, 'delete_reminder', 'L3', (r.meta.changes ?? 0) ? 'ok' : 'missing', `id=${id}`);
    return (r.meta.changes ?? 0) ? `Reminder #${id} hata diya.` : 'Ye reminder nahi mila.';
  }
  return null;
}
