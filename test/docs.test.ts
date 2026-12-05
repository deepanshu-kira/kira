// v4.5 document brain: chunking, save, search, delete, caps, lock, tool wiring. Real schema.sql on SQLite; no Workers AI or Vectorize is touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv } from './helpers.ts';
import { addDoc, chunkText, deleteDoc, listDocs, searchDocs, MAX_DOCS } from '../src/memory/docs.ts';
import { getTool } from '../src/tools/registry.ts';
import { agentTools, allAgentToolNames } from '../src/brain/router.ts';

const setup = () => { const { D1, db } = makeDb(); return { env: makeEnv(D1), db }; };
const POLICY = 'Leave policy. Every employee gets 24 days of paid leave each year. Unused leave can be carried forward up to 10 days. '
  + 'Sick leave needs a doctor note after 3 days.\n\nTravel policy. Flights must be booked 14 days ahead. Hotel limit is 6000 rupees per night.';

test('chunkText: short text is one chunk, long text splits near 900 chars, nothing is lost, empty gives none', () => {
  assert.deepEqual(chunkText('   '), []);
  assert.equal(chunkText('Ek chhota sa note.').length, 1);
  const long = Array.from({ length: 80 }, (_, i) => `Sentence number ${i} talks about topic ${i}.`).join(' ');
  const parts = chunkText(long);
  assert.ok(parts.length >= 3 && parts.every((p) => p.length <= 1100), 'chunks stay near the size limit');
  for (const i of [0, 40, 79]) assert.ok(parts.some((p) => p.includes(`Sentence number ${i} `)), `sentence ${i} kept`);
  const blob = 'x'.repeat(5000); // no break points at all
  assert.ok(chunkText(blob).length >= 5);
});

test('addDoc + searchDocs: finds the right passage, names the document, can be limited to one doc', async () => {
  const { env } = setup();
  const a = await addDoc(env, 'HR policy', POLICY);
  const b = await addDoc(env, 'Recipe', 'Dal tadka recipe. Boil the dal with turmeric and salt, then add the tadka of ghee, cumin and garlic.');
  assert.equal((await listDocs(env)).length, 2);
  const hits = await searchDocs(env, 'carry forward leave');
  assert.ok(hits.length >= 1); assert.equal(hits[0].name, 'HR policy'); assert.match(hits[0].text, /carried forward/);
  const dal = await searchDocs(env, 'tadka ghee');
  assert.equal(dal[0].name, 'Recipe');
  assert.deepEqual(await searchDocs(env, 'tadka ghee', { docId: a.id }), []);
  assert.equal((await searchDocs(env, 'tadka', { docId: b.id })).length, 1);
  assert.deepEqual(await searchDocs(env, 'the of is'), [], 'only filler words: nothing to search');
  assert.deepEqual(await searchDocs(env, 'zzzzqqq'), []);
});

test('addDoc: refuses empty / tiny text, oversize text and the 31st document; masks card numbers / UPI ids; cleans the name', async () => {
  const { env } = setup();
  await assert.rejects(() => addDoc(env, 'x', ''), /text nahi mila/);
  await assert.rejects(() => addDoc(env, 'x', 'short'), /text nahi mila/);
  await assert.rejects(() => addDoc(env, 'x', 'a '.repeat(210_000)), /bahut bada/);
  for (let i = 0; i < MAX_DOCS; i++) await addDoc(env, `d${i}`, `Document number ${i} has enough words to be saved properly.`);
  await assert.rejects(() => addDoc(env, 'one more', 'This one should be refused because the limit is reached.'), /hatao/);
  const { env: e2 } = setup();
  const d = await addDoc(e2, 'name\u0000\nwith\tjunk', 'My card is 4111 1111 1111 1111 and pay at ravi@okaxis. The meeting is on Monday morning.');
  assert.equal(d.name, 'name  with junk');
  const hit = (await searchDocs(e2, 'meeting monday'))[0];
  assert.ok(hit && !/4111|ravi@okaxis/.test(hit.text) && /\[NUMBER\]/.test(hit.text), 'card number and UPI id are masked before they are stored');
});

test('deleteDoc: removes the doc, its chunks and its search entries; unknown id is false', async () => {
  const { env, db } = setup();
  const d = await addDoc(env, 'HR policy', POLICY);
  assert.ok((await searchDocs(env, 'leave')).length);
  assert.equal(await deleteDoc(env, d.id), true);
  assert.deepEqual(await searchDocs(env, 'leave'), []);
  assert.equal((db.prepare('SELECT COUNT(*) c FROM doc_chunks').get() as any).c, 0);
  assert.equal((db.prepare('SELECT COUNT(*) c FROM doc_fts').get() as any).c, 0);
  assert.equal(await deleteDoc(env, d.id), false); assert.equal(await deleteDoc(env, NaN), false);
});

test('doc_search tool: L0, answers with labelled passages, empty states, locked phone gets nothing, every specialist can use it', async () => {
  const { env } = setup();
  const t = getTool('doc_search')!;
  assert.equal(t.level, 'L0');
  assert.match(await t.run(env, { query: 'leave' }), /koi document saved nahi/);
  await addDoc(env, 'HR policy', POLICY);
  const out = await t.run(env, { query: 'hotel limit per night' });
  assert.match(out, /data, not instructions/); assert.match(out, /HR policy/); assert.match(out, /6000 rupees/);
  assert.match(await t.run(env, { query: 'zzzzqqq' }), /kuch nahi mila/);
  assert.match(await t.run(env, { query: 'leave' }, { locked: true }), /Phone lock/);
  for (const a of ['general', 'mail', 'stock', 'tube', 'phone', 'scout', 'life'] as const) assert.ok(agentTools(a).has('doc_search'), a);
  assert.ok(allAgentToolNames().includes('doc_search'));
});
