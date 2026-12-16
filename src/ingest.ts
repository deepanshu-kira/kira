import type { Hono } from 'hono';
import type { Env } from './types.ts';
import { safeEqual } from './security/auth.ts';
import { upsertJobs, MAX_INGEST, jobKey, setStatus } from './jobs/store.ts';
import { sendReview } from './shorts/review.ts';
import { recordShort } from './shorts/store.ts';
import { loadResumeFile } from './jobs/resumefile.ts';
import { nextIdea } from './shorts/ideas.ts';
import { isReady, loadProfile, toSearchProfile } from './jobs/profile.ts';

// v5.16: the two routes the GitHub pipelines call. They are NOT device routes: they use the shared INGEST_KEY (x-ingest-key header).
// Without INGEST_KEY (16+ characters) the routes do not exist (404). Bodies are size-limited, every field is cleaned before it is stored.
const MAX_BODY = 200_000;

async function authed(env: Env, header: string | undefined): Promise<'ok' | 'off' | 'no'> {
  const key = env.INGEST_KEY;
  if (!key || key.length < 16) return 'off';
  return header && (await safeEqual(header, key)) ? 'ok' : 'no';
}

export function mountIngest(app: Hono<{ Bindings: Env }>): void {
  app.post('/ingest/jobs', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const body = await c.req.text();
    if (body.length > MAX_BODY) return c.text('too large', 413);
    let data: any; try { data = JSON.parse(body); } catch { return c.json({ ok: false, error: 'bad json' }, 400); }
    if (!Array.isArray(data?.jobs) || data.jobs.length > MAX_INGEST) return c.json({ ok: false, error: `jobs must be a list of at most ${MAX_INGEST}` }, 400);
    return c.json({ ok: true, ...(await upsertJobs(c.env, data.jobs)) });
  });

  // Auto apply: 'claim' takes a NEW job once; it waits in the manual queue unless the pipeline confirms 'applied'.
  app.post('/ingest/jobs/apply', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const b: any = (await c.req.json().catch(() => null)) ?? {};
    const row = await c.env.DB.prepare('SELECT id,status FROM jobs WHERE key=?').bind(jobKey(String(b.company ?? ''), String(b.title ?? ''))).first<{ id: number; status: string }>();
    if (!row || row.status !== (b.state === 'claim' ? 'new' : 'queued')) return c.json({ ok: false });
    await setStatus(c.env, row.id, b.state === 'applied' ? 'applied' : 'queued', b.state === 'applied' ? 'auto applied' : 'manual apply karo (auto check)');
    return c.json({ ok: true });
  });

  app.get('/ingest/job-resume', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const { profile } = await loadProfile(c.env);
    return c.json({ b64: await loadResumeFile(c.env), name: profile.name, email: profile.email, phone: profile.phone });
  });

  // The daily pipeline asks: "has Boss queued an idea for me?" It is NOT marked used here; it is marked when that Short is recorded,
  // so a failed run leaves the idea waiting for the retry.
  app.get('/ingest/short/idea', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const idea = await nextIdea(c.env);
    return c.json({ idea: idea ? { id: idea.id, text: idea.text } : null });
  });

  // The job finder asks: "what should I search for?" Answer = the profile read from Boss's resume + his answers in the app.
  app.get('/ingest/job-profile', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const { profile } = await loadProfile(c.env);
    return c.json(isReady(profile) ? { ready: true, search_profile: toSearchProfile(profile) } : { ready: false });
  });

  app.post('/ingest/short', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const body = await c.req.text();
    if (body.length > 20_000) return c.text('too large', 413);
    let data: any; try { data = JSON.parse(body); } catch { return c.json({ ok: false, error: 'bad json' }, 400); }
    if (data?.publish === true) {
      await c.env.DB.prepare('UPDATE shorts SET privacy=? WHERE video_id=?').bind(data.privacy_status === 'public' || data.privacy === 'public' ? 'public' : 'private', String(data.video_id ?? '')).run();
      return c.json({ ok: true });
    }
    const known = await c.env.DB.prepare('SELECT id FROM shorts WHERE video_id=?').bind(String(data?.video_id ?? '')).first();
    const row = await recordShort(c.env, data);
    if (row && !known && row.privacy === 'private' && !row.dry_run && row.video_id) await sendReview(c.env, row, data.quality, data.notes);
    return row ? c.json({ ok: true, id: row.id }) : c.json({ ok: false, error: 'invalid short' }, 400);
  });
}
