#!/usr/bin/env node
// Post-deploy smoke test: node scripts/smoke.mjs <worker-url> [device-token]
// Checks that the deployed Worker is the new version, that private routes refuse strangers, and that the dashboard is served.
// It sends no secret and changes nothing. One wrong pairing attempt counts toward the 5-attempt pairing lock (it resets on the next good pair).
const base = (process.argv[2] || process.env.KIRA_URL || '').replace(/\/+$/, '');
const token = process.argv[3] || process.env.KIRA_TOKEN || '';
if (!/^https?:\/\//.test(base)) { console.error('Use: node scripts/smoke.mjs https://<your-worker>.workers.dev [device-token]'); process.exit(2); }

let fails = 0, warns = 0;
const out = (tag, name, extra = '') => console.log(`${tag.padEnd(5)} ${name}${extra ? ' | ' + extra : ''}`);
const pass = (n, e) => out('PASS', n, e);
const fail = (n, e) => { fails++; out('FAIL', n, e); };
const warn = (n, e) => { warns++; out('WARN', n, e); };
async function go(path, init = {}) {
  try { return await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(15000), ...init }); }
  catch (e) { return { status: 0, error: String(e), headers: new Headers(), text: async () => '', json: async () => ({}) }; }
}

{
  const r = await go('/health');
  const j = r.status === 200 ? await r.json().catch(() => ({})) : {};
  if (r.status !== 200) fail('/health reachable', `status ${r.status} ${r.error ?? ''}`);
  else if (!j.ok) fail('/health says ok', JSON.stringify(j));
  else if (Number(j.phase) < 11) fail('Worker is the NEW version', `phase ${j.phase}; run: npx wrangler deploy`);
  else pass('/health ok, new version', `phase ${j.phase}`);
}
{
  const r = await go('/app/state');
  r.status === 401 ? pass('/app/state refuses a stranger (401)') : fail('/app/state refuses a stranger', `status ${r.status}`);
}
{
  const r = await go('/app/export');
  r.status === 401 ? pass('/app/export refuses a stranger (401)') : fail('/app/export refuses a stranger', `status ${r.status}`);
}
{
  const r = await go('/app/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'SMOKETST', name: 'smoke' }) });
  r.status === 403 ? pass('wrong pairing code refused (403)') : fail('wrong pairing code refused', `status ${r.status}`);
}
{
  const r = await go('/telegram', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  [401, 403].includes(r.status) ? pass('/telegram without the secret refused', `status ${r.status}`) : fail('/telegram without the secret refused', `status ${r.status}`);
}
{
  const r = await go('/dashboard/');
  const html = r.status === 200 ? await r.text() : '';
  if (r.status !== 200 || !/KIRA/.test(html)) fail('/dashboard/ served', `status ${r.status}`);
  else {
    pass('/dashboard/ served');
    const csp = r.headers.get('content-security-policy') || '';
    /default-src 'self'/.test(csp) ? pass('dashboard has its security policy header') : warn('dashboard security policy header missing', 'public/_headers was not applied');
  }
}
{
  const r = await go('/dashboard/dash.js');
  r.status === 200 ? pass('dashboard script served') : fail('dashboard script served', `status ${r.status}`);
}
if (token) {
  const h = { authorization: `Bearer ${token}` };
  const s = await go('/app/state', { headers: h });
  if (s.status === 200) { const j = await s.json(); pass('your device token works', `google=${j.google} stopped=${j.stopped}`); }
  else fail('your device token works', `status ${s.status} (re-pair with /pair)`);
  const hl = await go('/app/health', { headers: h });
  if (hl.status === 200) { const j = await hl.json(); (j.problems || []).length ? warn('health has warnings', j.problems.join(' || ')) : pass('health: no warnings'); }
  else fail('/app/health', `status ${hl.status}`);
} else console.log('INFO  no device token given: skipped the logged-in checks (pass one as the 2nd argument)');

console.log(`\n${fails ? 'FAILED' : 'OK'}: ${fails} fail, ${warns} warn`);
process.exit(fails ? 1 : 0);
