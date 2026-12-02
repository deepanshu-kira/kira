// The smoke script is checked against a tiny fake server that behaves like a correct NEW deploy, an OLD deploy, and a leaky one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';

function serve(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<{ url: string; close: () => void }> {
  return new Promise((resolve) => {
    const s = http.createServer(handler).listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, close: () => s.close() }));
  });
}
const run = (url: string, token = '') => new Promise<{ code: number | null; out: string }>((resolve) => {
  import('node:child_process').then(({ execFile }) => execFile('node', ['scripts/smoke.mjs', url, ...(token ? [token] : [])], (err, stdout) => resolve({ code: err ? (err as any).code : 0, out: stdout })));
});
void spawnSync;

const good = (phase = 11, csp = true) => (req: http.IncomingMessage, res: http.ServerResponse) => {
  const u = req.url ?? '';
  if (u === '/health') { res.setHeader('content-type', 'application/json'); return void res.end(JSON.stringify({ ok: true, phase })); }
  if (u.startsWith('/app/pair')) { res.statusCode = 403; return void res.end('{}'); }
  if (u === '/telegram') { res.statusCode = 403; return void res.end('forbidden'); }
  if (u.startsWith('/app/') && !(req.headers.authorization === 'Bearer T')) { res.statusCode = 401; return void res.end('{}'); }
  if (u === '/app/state') return void res.end(JSON.stringify({ google: 'read', stopped: false }));
  if (u === '/app/health') return void res.end(JSON.stringify({ lines: [], problems: ['Google connect nahi hai'] }));
  if (u === '/dashboard/') { if (csp) res.setHeader('content-security-policy', "default-src 'self'"); return void res.end('<title>KIRA</title>'); }
  if (u === '/dashboard/dash.js') return void res.end('//');
  res.statusCode = 404; res.end();
};

test('smoke: a correct new deploy passes; the token checks run and warnings do not fail it', async () => {
  const s = await serve(good());
  try {
    const a = await run(s.url);
    assert.equal(a.code, 0, a.out); assert.match(a.out, /PASS .*new version/); assert.match(a.out, /skipped the logged-in checks/);
    const b = await run(s.url, 'T');
    assert.equal(b.code, 0, b.out); assert.match(b.out, /PASS .*device token works/); assert.match(b.out, /WARN .*health has warnings/);
  } finally { s.close(); }
});

test('smoke: an OLD deploy, a leaky route and a wrong token are all reported as FAIL', async () => {
  const old = await serve(good(9));
  try { const r = await run(old.url); assert.equal(r.code, 1); assert.match(r.out, /FAIL .*NEW version[\s\S]*run: npx wrangler deploy/); } finally { old.close(); }
  const leaky = await serve((req, res) => (req.url === '/app/export' ? void res.end('{"facts":[]}') : good()(req, res)));
  try { const r = await run(leaky.url); assert.equal(r.code, 1); assert.match(r.out, /FAIL\s+\/app\/export refuses a stranger/); } finally { leaky.close(); }
  const s = await serve(good());
  try { const r = await run(s.url, 'WRONG'); assert.equal(r.code, 1); assert.match(r.out, /FAIL .*device token works/); } finally { s.close(); }
});

test('smoke: a missing security header is only a warning; an unreachable server fails', async () => {
  const s = await serve(good(11, false));
  try { const r = await run(s.url); assert.equal(r.code, 0, r.out); assert.match(r.out, /WARN .*security policy header missing/); } finally { s.close(); }
  const r = await run('http://127.0.0.1:1');
  assert.equal(r.code, 1); assert.match(r.out, /FAIL\s+\/health reachable/);
});
