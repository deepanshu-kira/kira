// v5.20 Instagram dashboard tab: the pure helpers (caption split, hashtag add, checks, time slots) run in a bare VM, no DOM and no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../public/dashboard/instagram.js', import.meta.url), 'utf8');
const store = new Map<string, string>();
const ctx = vm.createContext({ store: { get: (k: string, d: unknown = null) => (store.has(k) ? store.get(k) : d), set: (k: string, v: string) => { store.set(k, v); } }, Date, JSON, Math, Number, String, Set, Map, Array, Object });
vm.runInContext(src, ctx);
const run = (code: string) => vm.runInContext(code, ctx);

test('igParseCaption splits 3 options and the hashtag line', () => {
  ctx.t = ['Option 1:', 'Dukaan khuli hai. Instagram par bhi? Website ₹1,999 se.', '', 'Option 2:', 'Customer pehle phone mein dhundhta hai. WhatsApp karo.', '', 'Option 3:', 'Ek team, ek plan. Comment karo "plan".', '', 'HASHTAGS: #scaleara #nfctag #websitedevelopment #smallbusinessindia'].join('\n');
  const r = run('igParseCaption(t)');
  assert.equal(r.options.length, 3);
  assert.match(r.options[0], /^Dukaan khuli hai/);
  assert.deepEqual([...r.tags], ['#scaleara', '#nfctag', '#websitedevelopment', '#smallbusinessindia']);
});

test('igParseCaption falls back to paragraphs and never returns nothing for plain text', () => {
  ctx.t = 'Pehli line yahan hai aur kaafi lambi hai taaki 40 se zyada akshar ho jayein.\n\nDusri caption bhi itni lambi hai ki wo alag hissa maani jaye, theek hai.';
  assert.equal(run('igParseCaption(t)').options.length, 2);
  ctx.t = 'chhota';
  assert.equal(run('igParseCaption(t)').options.length, 1);
  ctx.t = '';
  assert.equal(run('igParseCaption(t)').options.length, 0);
});

test('igAddTags adds only new tags and stops at 30', () => {
  ctx.c = 'Hello\n\n#a #b'; ctx.s = '#b #c #d';
  const r = run('igAddTags(c, s)');
  assert.equal(r.added, 2); assert.equal(r.text, 'Hello\n\n#a #b #c #d');
  ctx.c = 'Hello'; ctx.s = '#x';
  assert.equal(run('igAddTags(c, s)').text, 'Hello\n\n#x');
  ctx.c = Array.from({ length: 30 }, (_, i) => '#t' + i).join(' '); ctx.s = '#extra';
  const full = run('igAddTags(c, s)'); assert.equal(full.added, 0); assert.equal(full.full, true);
});

test('igCheck gives advice for hook, hashtags, CTA and the link type', () => {
  const good = run(`igCheck('reel', 'https://x.com/a.mp4', 'Instagram par bhi? WhatsApp karo\\n\\n#a #b #c #d #e')`);
  assert.ok(good.every(([ok]: [boolean]) => ok), JSON.stringify(good));
  const bad = run(`igCheck('image', 'https://x.com/a.png', '')`);
  assert.ok(bad.some(([ok, t]: [boolean, string]) => !ok && /JPEG|jpg/i.test(t)));
  assert.ok(bad.some(([ok, t]: [boolean, string]) => !ok && /khali/.test(t)));
  assert.ok(run(`igCheck('carousel', 'a b', 'x')`).some(([ok, t]: [boolean, string]) => ok && /2 media/.test(t)));
});

test('igSlot never returns a past time and igNudge reads the last post date', () => {
  const now = new Date(2026, 11, 20, 20, 0, 0);
  ctx.now = now;
  const t = run('igSlot(0, 19, 30, now)');
  assert.ok(t.getTime() > now.getTime() && t.getDate() === 21 && t.getHours() === 19);
  assert.match(run('igLocalInput(igSlot(1, 12, 30, now))'), /^2026-12-21T12:30$/);
  ctx.n = Date.parse('2026-12-20T12:00:00Z');
  ctx.m1 = [{ ts: '2026-12-10T12:00:00Z' }]; assert.match(run('igNudge(m1, n)'), /10 din pehle/);
  ctx.m2 = [{ ts: '2026-12-20T05:00:00Z' }]; assert.match(run('igNudge(m2, n)'), /ho chuki/);
  assert.match(run('igNudge([], n)'), /Pehli post/);
});

test('own hashtag sets survive bad storage and stay at 8', () => {
  store.set('ig_tagsets', 'not json');
  assert.ok(run('igLoadTags()').length >= 5);
  store.set('ig_tagsets', JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ n: 'S' + i, t: '#t' + i + ' #u' + i }))));
  assert.equal(run('igLoadTags().filter((o) => o.c).length'), 8);
});

test('the tab stays safe: no markup injection, only the open section loads, every icon exists', () => {
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write|eval\(/.test(src));
  assert.match(src, /secs\[key\]\(\)/);
  const icons = new Set([...readFileSync(new URL('../public/dashboard/dash.js', import.meta.url), 'utf8').match(/const ICONS = \{([\s\S]*?)\n\};/)![1].matchAll(/^\s*([a-z0-9_]+):\s*'/gm)].map((m) => m[1]));
  for (const m of src.matchAll(/'(?:pri|ghost|)',\s*'([a-z]+)'\)/g)) assert.ok(icons.has(m[1]), 'icon ' + m[1]);
});
