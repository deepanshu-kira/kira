// Run by test/ui/fitness_e2e.py. Test-only bridge: real Worker routes (appRoutes) + real schema on SQLite + the real static files, on one origin.
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { makeDb, makeEnv } from '../helpers.ts';
import { appRoutes } from '../../src/app/routes.ts';
import { createPairCode, redeemPairCode } from '../../src/app/devices.ts';
import { fitCommand } from '../../src/fitness/commands.ts';
import { dayView } from '../../src/fitness/store.ts';
import { istParts } from '../../src/friday/schedule.ts';
const PUB = new URL('../../public', import.meta.url).pathname;
const hdr = readFileSync(PUB + '/_headers', 'utf8');
const CSP = /\/fitness\/\*\n\s+Content-Security-Policy: (.*)/.exec(hdr)![1].trim();
const DASH_CSP = /\/dashboard\/\*\n\s+Content-Security-Policy: (.*)/.exec(hdr)![1].trim();
const { D1, db } = makeDb(); const env = makeEnv(D1);
const token = (await redeemPairCode(env, await createPairCode(env), 'e2e'))!;
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
http.createServer(async (rq, rs) => {
  const url = new URL(rq.url!, 'http://127.0.0.1:8798');
  const chunks: Buffer[] = []; for await (const c of rq) chunks.push(c as Buffer); const body = Buffer.concat(chunks);
  if (url.pathname === '/__token') return void rs.end(token);
  if (url.pathname === '/__cmd') { const t = await fitCommand(env, url.searchParams.get('text')!); return void rs.end(String(t)); }
  if (url.pathname === '/__dump') { const day = istParts().day; return void rs.end(JSON.stringify({ view: await dayView(env, day), pending: db.prepare('SELECT COUNT(*) c FROM fit_ops WHERE applied=0').get(), applied: db.prepare('SELECT COUNT(*) c FROM fit_ops WHERE applied=1').get(), row: db.prepare('SELECT u, length(data) n, length(plan) pn FROM fit_state').get() })); }
  if (url.pathname.startsWith('/app/')) {
    const r = await appRoutes.fetch(new Request('http://x' + url.pathname.slice(4) + url.search, { method: rq.method, headers: rq.headers as any, body: ['GET', 'HEAD'].includes(rq.method!) ? undefined : body }), env);
    rs.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'text/plain' }); return void rs.end(Buffer.from(await r.arrayBuffer()));
  }
  let f = join(PUB, url.pathname); if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!existsSync(f)) { rs.writeHead(404); return void rs.end('nf'); }
  const h: Record<string, string> = { 'content-type': MIME[extname(f)] ?? 'application/octet-stream' };
  if (url.pathname.startsWith('/fitness/')) h['content-security-policy'] = CSP;
  if (url.pathname.startsWith('/dashboard/')) h['content-security-policy'] = DASH_CSP;
  rs.writeHead(200, h); rs.end(readFileSync(f));
}).listen(8798, '127.0.0.1', () => console.log('READY'));
