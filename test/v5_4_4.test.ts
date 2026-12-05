// v5.4.4: the phone sends its position with every message. Saving it must never hold a chat answer back (no waiting for the place-name web lookup).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { setSetting } from '../src/db.ts';
import { getLocation, saveLocationQuick, fillPlace } from '../src/lib/location.ts';
import { appRoutes } from '../src/app/routes.ts';
import { createPairCode, redeemPairCode } from '../src/app/devices.ts';

const HAZ = { address: { suburb: 'Hazratganj', city: 'Lucknow', state: 'Uttar Pradesh' } };
const PLACE = 'Hazratganj, Lucknow, Uttar Pradesh';
const lookups = (f: { calls: string[] }) => f.calls.filter((u) => u.includes('nominatim')).length;

test('location (chat path): saved at once with no web request, place looked up afterwards and only once per spot', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1);
  const f = stubFetch({ 'nominatim.openstreetmap.org': HAZ });
  try {
    assert.equal(await saveLocationQuick(env, 0, 0), null);
    assert.equal(await saveLocationQuick(env, 'abc', 5), null);
    assert.equal(await saveLocationQuick(env, 95, 5), null);
    assert.equal(await saveLocationQuick(env, null, null), null);

    const loc = (await saveLocationQuick(env, 26.8467, 80.9462, 12))!;
    assert.equal(loc.place, undefined);
    assert.equal(lookups(f), 0, 'saving the position did not wait for the web');
    assert.equal((await getLocation(env))!.acc, 12);

    await fillPlace(env, loc);
    assert.equal((await getLocation(env))!.place, PLACE);
    assert.equal(lookups(f), 1);

    const again = (await saveLocationQuick(env, 26.8468, 80.9463))!; // same spot, a moment later: keeps the name, writes nothing, no new lookup
    assert.equal(again.place, PLACE); assert.equal(again.ts, loc.ts);
    await fillPlace(env, again);
    assert.equal(lookups(f), 1);

    const far = (await saveLocationQuick(env, 28.6139, 77.209))!; // a different city: the old name must not be kept
    assert.equal(far.place, undefined);
    await fillPlace(env, far);
    assert.equal(lookups(f), 2);
  } finally { f.restore(); }
});

test('location (chat path): a failed place lookup is not repeated for every message, and is retried after 10 minutes', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1);
  const f = stubFetch({ 'nominatim.openstreetmap.org': new Response('busy', { status: 500 }) });
  try {
    const loc = (await saveLocationQuick(env, 26.9, 80.9))!;
    await fillPlace(env, loc);
    let cur = (await getLocation(env))!;
    assert.equal(cur.place, undefined); assert.equal(typeof cur.tried, 'number');
    assert.equal(lookups(f), 1);
    await fillPlace(env, cur); // straight away: skipped
    assert.equal(lookups(f), 1);
    await setSetting(env, 'loc', JSON.stringify({ ...cur, tried: Date.now() - 11 * 60_000 }));
    cur = (await getLocation(env))!;
    await fillPlace(env, cur); // ten minutes later: tries again
    assert.equal(lookups(f), 2);
  } finally { f.restore(); }
});

test('location (chat path): a late place name never overwrites a newer position', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1);
  const f = stubFetch({ 'nominatim.openstreetmap.org': HAZ });
  try {
    const first = (await saveLocationQuick(env, 26.8467, 80.9462))!;
    await setSetting(env, 'loc', JSON.stringify({ lat: 28.6, lon: 77.2, ts: first.ts + 5000 })); // Boss sent a newer fix while the lookup ran
    await fillPlace(env, first);
    const cur = (await getLocation(env))!;
    assert.equal(cur.lat, 28.6); assert.equal(cur.place, undefined);
  } finally { f.restore(); }
});

test('/app/chat and /app/chat/stream answer without waiting for the place-name lookup', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'k' } as any);
  await setSetting(env, 'quiet_start', 'off');
  const reply = { candidates: [{ content: { parts: [{ text: JSON.stringify({ say: 'theek hai', tool: null, remember: [] }) }] } }] };
  const f = stubFetch({ generativelanguage: (u: string) => (u.includes('streamGenerateContent') ? new Response(`data: ${JSON.stringify(reply)}\n\n`, { headers: { 'content-type': 'text/event-stream' } }) : reply) });
  const stubbed = globalThis.fetch;
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  globalThis.fetch = (async (i: any, init?: any) => {
    if (String(i?.url ?? i).includes('nominatim')) { await gate; return new Response(JSON.stringify(HAZ), { headers: { 'content-type': 'application/json' } }); }
    return stubbed(i, init);
  }) as typeof fetch;
  const within = <T>(p: Promise<T>, ms = 4000) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('the answer waited for the place lookup')), ms))]);
  try {
    const tok = (await redeemPairCode(env, await createPairCode(env), 'test'))!;
    const headers = { authorization: 'Bearer ' + tok, 'content-type': 'application/json' };
    const body = JSON.stringify({ text: 'ek kaam batao jo abhi karna chahiye', lat: 26.8467, lon: 80.9462, acc: 10 });

    const res = await within(appRoutes.request('/chat/stream', { method: 'POST', headers, body }, env));
    assert.equal(res.status, 200);
    const streamed = await within(res.text());
    assert.match(streamed, /event: final/);
    const plain = await within(appRoutes.request('/chat', { method: 'POST', headers, body }, env));
    assert.equal(plain.status, 200);

    const saved = (await getLocation(env))!;
    assert.ok(Math.abs(saved.lat - 26.8467) < 1e-4, 'the position was saved');
    assert.equal(saved.place, undefined, 'the place name is still being looked up');

    release();
    for (let i = 0; i < 100 && !(await getLocation(env))!.place; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await getLocation(env))!.place, PLACE);
  } finally { release(); globalThis.fetch = stubbed; f.restore(); }
});
