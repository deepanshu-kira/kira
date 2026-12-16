import test from 'node:test';
import assert from 'node:assert/strict';
import { triggerJobFinder } from '../src/jobs/dispatch.ts';

test('job finder button dispatches jobs.yml, and explains missing secrets', async () => {
  assert.match((await triggerJobFinder({} as any)).message, /GITHUB_TOKEN/);
  const real = globalThis.fetch;
  let url = '';
  globalThis.fetch = (async (u: any) => { url = String(u); return new Response(null, { status: 204 }); }) as any;
  try {
    assert.equal((await triggerJobFinder({ GITHUB_TOKEN: 't', GITHUB_REPO: 'me/kira' } as any)).ok, true);
    assert.equal(url, 'https://api.github.com/repos/me/kira/actions/workflows/jobs.yml/dispatches');
  } finally { globalThis.fetch = real; }
});
