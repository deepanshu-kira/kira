import type { Hono } from 'hono';
import type { Env } from './types.ts';
import { safeEqual } from './security/auth.ts';
import { upsertJobs, MAX_INGEST, jobKey, setStatus } from './jobs/store.ts';
import { autoAllowed, autoAppliedToday, autoPlan, getAutoApply } from './jobs/autoapply.ts';
import { saveAutoResult } from './jobs/autorun.ts';
import { dropSession, isSite, listSessions, loadSession, markVerified, saveSession, SESSION_SITES } from './jobs/sessions.ts';
import { autoSkipReason } from './jobs/platforms.ts';
import { proactive } from './friday/notify.ts';
import { sendReview } from './shorts/review.ts';
import { scheduleShort } from './shorts/auto.ts';
import { recordShort, saveQueue } from './shorts/store.ts';
import { loadResumeFile } from './jobs/resumefile.ts';
import { nextIdea } from './shorts/ideas.ts';
import { isReady, loadProfile, toSearchProfile } from './jobs/profile.ts';
import { autogenAdd, autogenPlan } from './instagram/autogen.ts';
import { isManualKind, manualPlan } from './instagram/manual.ts';
import { isVoiceKind, savedVoice } from './app/voiceprefs.ts';
import { tuning } from './growth/run.ts';

// v5.16: the two routes the GitHub pipelines call. They are NOT device routes: they use the shared INGEST_KEY (x-ingest-key header).
// Without INGEST_KEY (16+ characters) the routes do not exist (404). Bodies are size-limited, every field is cleaned before it is stored.
const MAX_BODY = 200_000;

async function authed(env: Env, header: string | undefined): Promise<'ok' | 'off' | 'no'> {
  const key = env.INGEST_KEY;
  if (!key || key.length < 16) return 'off';
  return header && (await safeEqual(header, key)) ? 'ok' : 'no';
}

export function mountIngest(app: Hono<{ Bindings: Env }>): void {
  // v5.19: the GitHub media pipeline (shorts/brandmedia) asks what Instagram needs, then registers what it made.
  app.get('/ingest/igmedia/plan', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const m = c.req.query('manual'); // v5.22: Boss's own "Photo banao / Reel banao" click. The topic is read from KIRA's own record, never from the URL.
    return c.json(isManualKind(m) ? await manualPlan(c.env, m) : await autogenPlan(c.env));
  });
  app.get('/ingest/voice', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const k = c.req.query('for');
    return c.json({ prefs: isVoiceKind(k) ? await savedVoice(c.env, k) : {} });
  });
  app.get('/ingest/tune', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    return c.json({ tune: await tuning(c.env) });
  });
  app.post('/ingest/igmedia', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const body = await c.req.text();
    if (body.length > 20_000) return c.text('too large', 413);
    let b: any; try { b = JSON.parse(body); } catch { return c.json({ ok: false, error: 'bad json' }, 400); }
    try { const id = await autogenAdd(c.env, b); return c.json({ ok: true, id, duplicate: id === null }); } catch (e) { return c.json({ ok: false, error: String((e as Error).message ?? e).slice(0, 160) }, 422); }
  });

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
  // A claim is refused once today's cap is used up, and for any link that is not a supported company form.
  app.post('/ingest/jobs/apply', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const b: any = (await c.req.json().catch(() => null)) ?? {};
    const claim = b.state === 'claim';
    const row = await c.env.DB.prepare('SELECT id,status,title,company,apply_link FROM jobs WHERE key=?').bind(jobKey(String(b.company ?? ''), String(b.title ?? ''))).first<{ id: number; status: string; title: string; company: string; apply_link: string }>();
    if (!row || row.status !== (claim ? 'new' : 'queued')) return c.json({ ok: false });
    if (claim) { // the single gate: supported site, Boss's own rules (site off, company block, title words) and the daily cap
      const cfg = await getAutoApply(c.env);
      if (!autoAllowed(row.apply_link, (await listSessions(c.env)).map((x) => x.site)) || autoSkipReason(row, cfg) || (await autoAppliedToday(c.env)) >= cfg.limit) return c.json({ ok: false });
    }
    const applied = b.state === 'applied';
    await setStatus(c.env, row.id, applied ? 'applied' : 'queued', applied ? 'auto applied' : 'manual apply karo (auto check)');
    if (applied) await proactive(c.env, 'jobs', `Auto apply ho gaya, Boss: ${row.company} (${row.title}). 7 din tak jawab na aaye to yaad dilaungi.`, 'silent').catch(() => 'held');
    return c.json({ ok: true });
  });

  // Login sessions: login_once.py saves one (POST), the finder loads it (GET) and reports it dead (expired) so Boss is told to log in again.
  app.post('/ingest/job-session', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const body = await c.req.text();
    if (body.length > 450_000) return c.text('too large', 413);
    let b: any; try { b = JSON.parse(body); } catch { return c.json({ ok: false, error: 'bad json' }, 400); }
    if (!isSite(b?.site)) return c.json({ ok: false, error: 'unknown site' }, 400);
    if (b.verified === true) { await markVerified(c.env, b.site); return c.json({ ok: true }); }
    if (b.expired === true) {
      await dropSession(c.env, b.site);
      await proactive(c.env, 'jobs', `${SESSION_SITES[b.site].label} ka login expire ho gaya, Boss. Computer par "python login_once.py ${b.site}" dobara chalao, tab auto apply wahan phir chalega.`, 'normal').catch(() => 'held');
      return c.json({ ok: true });
    }
    const r = await saveSession(c.env, b.site, typeof b.state === 'string' ? b.state : JSON.stringify(b.state ?? {}));
    if (r === 'no-key') return c.json({ ok: false, error: 'Worker mein TOKEN_ENC_KEY secret set karo: login session uske bina store nahi hota.' }, 400);
    return r === 'ok' ? c.json({ ok: true }) : c.json({ ok: false, error: 'session file galat hai' }, 400);
  });
  app.get('/ingest/job-session', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const site = c.req.query('site') ?? '';
    return c.json({ state: isSite(site) ? await loadSession(c.env, site) : null });
  });

  // What the job finder should do about auto apply: switch, minimum match, how many it may still apply to today, and older NEW jobs still waiting.
  // v5.18: what an auto apply run did (applied / left for manual / why it did not run). Stored for the dashboard and sent to Telegram.
  app.post('/ingest/auto-apply/result', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const body = await c.req.text();
    if (body.length > 30_000) return c.text('too large', 413);
    let data: any; try { data = JSON.parse(body); } catch { return c.json({ ok: false, error: 'bad json' }, 400); }
    const r = await saveAutoResult(c.env, data);
    return r ? c.json({ ok: true }) : c.json({ ok: false, error: 'invalid result' }, 400);
  });

  app.get('/ingest/auto-apply', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    return c.json(await autoPlan(c.env));
  });

  app.get('/ingest/job-resume', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const { profile } = await loadProfile(c.env);
    // the extra answers let the pipeline fill common form fields (LinkedIn, salary, notice period); anything it cannot match stays for Boss
    return c.json({ b64: await loadResumeFile(c.env), name: profile.name, email: profile.email, phone: profile.phone, linkedin: profile.linkedin, github: profile.github, portfolio: profile.portfolio, expected_ctc: profile.expected_ctc, current_ctc: profile.current_ctc, notice_period: profile.notice_period, location: profile.locations?.[0] ?? '' });
  });

  // The daily pipeline asks: "has Boss queued an idea for me?" It is NOT marked used here; it is marked when that Short is recorded,
  // so a failed run leaves the idea waiting for the retry.
  app.get('/ingest/short/idea', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const skip = (c.req.query('skip') ?? '').split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0);
    const idea = await nextIdea(c.env, skip);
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

  // v5.17: the pipeline lists the Shorts it made in advance (waiting for their upload), so the dashboard can show them as the queue.
  app.post('/ingest/short/queue', async (c) => {
    const a = await authed(c.env, c.req.header('x-ingest-key'));
    if (a === 'off') return c.text('not found', 404);
    if (a === 'no') return c.text('forbidden', 403);
    const body = await c.req.text();
    if (body.length > 20_000) return c.text('too large', 413);
    let data: any; try { data = JSON.parse(body); } catch { return c.json({ ok: false, error: 'bad json' }, 400); }
    return c.json({ ok: true, items: (await saveQueue(c.env, data?.items)).length });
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
    if (row && !known && row.privacy === 'private' && !row.dry_run && row.video_id) {
      // safety fail wali video kabhi auto public nahi hoti
      if (data.safe === false || !(await scheduleShort(c.env, row, data.quality, data.notes))) await sendReview(c.env, row, data.quality, data.notes, data.safe === false ? 'Safety check ne roka: ye apne-aap public NAHI hogi.' : 'Auto approve chalu nahi hai (GITHUB_TOKEN / GITHUB_REPO dekho ya shorts_auto off hai).');
    }
    return row ? c.json({ ok: true, id: row.id }) : c.json({ ok: false, error: 'invalid short' }, 400);
  });
}
