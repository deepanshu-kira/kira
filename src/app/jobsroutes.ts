import type { Hono } from 'hono';
import type { Env } from '../types.ts';
import { alertMin, applyAll, isStatus, jobCounts, listJobs, setStatus, setStatusMany } from '../jobs/store.ts';
import { getQueue, listShorts, streak, todaysShort } from '../shorts/store.ts';
import { dispatchConfigured, triggerShort } from '../shorts/dispatch.ts';
import { triggerJobFinder } from '../jobs/dispatch.ts';
import { autoAppliedToday, getAutoApply, saveAutoApply } from '../jobs/autoapply.ts';
import { autoMissing, autoNowActive, getAutoResult, resultText, runAutoNow } from '../jobs/autorun.ts';
import { loadResumeFile } from '../jobs/resumefile.ts';
import { loadProfile } from '../jobs/profile.ts';
import { dropSession, isSite, listSessions, SESSION_SITES } from '../jobs/sessions.ts';
import { dayOf, THEMES } from '../shorts/plan.ts';
import { istDateKey } from '../lib/time.ts';
import { ToolRefusal } from '../tools/errors.ts';
import { clearProfile, clearResumeText, profileView, saveEdits } from '../jobs/profile.ts';
import { saveResumeFile } from '../jobs/resumefile.ts';
import { processResume } from '../jobs/resume.ts';
import { reviewShort } from '../shorts/review.ts';
import { addIdea, dropIdea, getIdea, listIdeas } from '../shorts/ideas.ts';

// v5.16 dashboard routes for the Jobs and Shorts tabs. Every route needs the device token (set in routes.ts, same as /yt/*).
type App = Hono<{ Bindings: Env; Variables: { dev: string } }>;
const json = async (c: any): Promise<any> => (await c.req.json().catch(() => null)) ?? {};

export function mountJobs(app: App): void {
  app.get('/jobs', async (c) => {
    const status = c.req.query('status') ?? 'new';
    const minMatch = Number(c.req.query('min')) || 0;
    const [jobs, counts, alert] = await Promise.all([
      listJobs(c.env, { status, minMatch, q: (c.req.query('q') ?? '').slice(0, 60) || undefined, limit: Number(c.req.query('limit')) || 80 }),
      jobCounts(c.env), alertMin(c.env),
    ]);
    return c.json({ jobs, counts, alert_min: alert });
  });

  // ---- resume + profile (v5.16.1)
  app.get('/jobs/profile', async (c) => c.json(await profileView(c.env)));

  // Body: { name, mime?, b64 } for pdf/docx/txt files, or { name, text } for pasted text. 8 MB cap (a 4 MB file is ~5.4 MB as base64).
  app.post('/jobs/resume', async (c) => {
    if (Number(c.req.header('content-length')) > 8_000_000) return c.json({ error: 'Resume bahut bada hai (4 MB tak chalega).' }, 413);
    const b = await json(c);
    try {
      const r = await processResume(c.env, { name: String(b.name ?? 'resume').slice(0, 120), mime: typeof b.mime === 'string' ? b.mime : '', text: typeof b.text === 'string' ? b.text : undefined, b64: typeof b.b64 === 'string' ? b.b64 : undefined });
      await saveResumeFile(c.env, typeof b.b64 === 'string' && /\.pdf$/i.test(String(b.name)) ? b.b64 : ''); // never keep an older PDF
      return c.json({ ok: true, method: r.method, ...(await profileView(c.env)) });
    } catch (e) {
      if (e instanceof ToolRefusal) return c.json({ error: e.message }, 400);
      console.error('resume failed', String(e).slice(0, 160));
      return c.json({ error: 'Resume padh nahi paayi. Thodi der baad try karo.' }, 500);
    }
  });

  // Boss's own answers/corrections. Fields sent here are remembered as "his": a later resume never overwrites them.
  app.post('/jobs/profile', async (c) => { await saveEdits(c.env, await json(c)); return c.json({ ok: true, ...(await profileView(c.env)) }); });
  app.post('/jobs/resume/delete', async (c) => { await clearResumeText(c.env); await saveResumeFile(c.env, ''); return c.json({ ok: true, ...(await profileView(c.env)) }); });
  app.post('/jobs/profile/reset', async (c) => { await clearProfile(c.env); await saveResumeFile(c.env, ''); return c.json({ ok: true, ...(await profileView(c.env)) }); });

  // One click: queue the best new jobs. The page then opens their links and offers "Sab applied".
  app.post('/jobs/find', async (c) => c.json(await triggerJobFinder(c.env)));

  // Auto apply switch (v5.17): on/off, minimum match, daily cap. `ready` says whether a PDF resume and name/email/phone are saved, which the pipeline needs.
  const autoView = async (c: any) => {
    const [cfg, done, missing, running, last] = await Promise.all([getAutoApply(c.env), autoAppliedToday(c.env), autoMissing(c.env), autoNowActive(c.env), getAutoResult(c.env)]);
    return { ...cfg, applied_today: done, running, last: last ? { ...last, text: resultText(last, 40) } : null, ready: !missing.length, missing, can_run: dispatchConfigured(c.env), sessions: await listSessions(c.env), sites: Object.fromEntries(Object.entries(SESSION_SITES).map(([k, v]) => [k, v.label])), can_store_sessions: !!c.env.TOKEN_ENC_KEY };
  };
  app.get('/jobs/auto-apply', async (c) => c.json(await autoView(c)));
  // "Auto apply abhi chalao": one run now (works even when the switch is off); the result comes back through /ingest/auto-apply/result.
  app.post('/jobs/auto-apply/run', async (c) => { const r = await runAutoNow(c.env); return c.json({ ...r, ...(await autoView(c)) }, r.ok ? 200 : 422); });
  app.post('/jobs/auto-apply', async (c) => {
    const b = await json(c);
    await saveAutoApply(c.env, { enabled: typeof b.enabled === 'boolean' ? b.enabled : undefined, min: b.min, limit: b.limit });
    return c.json({ ok: true, ...(await autoView(c)) });
  });

  app.post('/jobs/sessions/delete', async (c) => { const b = await json(c); if (isSite(b.site)) await dropSession(c.env, b.site); return c.json({ ok: true, sessions: await listSessions(c.env) }); });

  app.post('/jobs/apply-all', async (c) => {
    const b = await json(c);
    const queue = await applyAll(c.env, { minMatch: Number(b.min_match) || 60, limit: Number(b.limit) || 25 });
    return c.json({ ok: true, queue, counts: await jobCounts(c.env) });
  });

  app.post('/jobs/mark', async (c) => {
    const b = await json(c);
    if (!isStatus(b.status)) return c.json({ error: 'status galat hai' }, 400);
    const ids = Array.isArray(b.ids) ? b.ids.map(Number) : [];
    return c.json({ ok: true, changed: await setStatusMany(c.env, ids, b.status), counts: await jobCounts(c.env) });
  });

  app.post('/jobs/:id/status', async (c) => {
    const b = await json(c);
    if (!isStatus(b.status)) return c.json({ error: 'status galat hai' }, 400);
    const j = await setStatus(c.env, Number(c.req.param('id')), b.status, typeof b.note === 'string' ? b.note : undefined);
    return j ? c.json({ ok: true, job: j, counts: await jobCounts(c.env) }) : c.json({ error: 'job nahi mila' }, 404);
  });
}

export function mountShorts(app: App): void {
  app.get('/shorts', async (c) => {
    const today = istDateKey();
    const [done, list, all, ideas, queue] = await Promise.all([todaysShort(c.env), listShorts(c.env, 20), listShorts(c.env, 60), listIdeas(c.env, 'queued'), getQueue(c.env)]);
    return c.json({
      today, theme: THEMES[dayOf(today)], done, list, streak: streak([...new Set(all.filter((s) => !s.dry_run).map((s) => s.ist_day))], today),
      can_trigger: dispatchConfigured(c.env), themes: THEMES, ideas, queue,
    });
  });

  // Make a Short now. `idea` = any text; `idea_id` = a queued idea (marked used when its Short is recorded). With an idea, a second Short
  // on the same day is allowed only when the page says so (`force`).
  app.post('/shorts/run', async (c) => {
    const b = await json(c);
    let idea = typeof b.idea === 'string' ? b.idea : '', ideaId = Number(b.idea_id) || undefined;
    if (ideaId) { const q = await getIdea(c.env, ideaId); if (!q || q.status !== 'queued') return c.json({ ok: false, message: 'Yeh idea ab queue mein nahi hai.' }, 404); idea = q.text; }
    const r = await triggerShort(c.env, { idea, idea_id: ideaId, day: typeof b.day === 'string' ? b.day : '', dry_run: !!b.dry_run, force: !!b.force, trending: !!b.trending, prepare: !!b.prepare, post_queued: !!b.post_queued });
    return c.json(r, r.ok ? 200 : 422);
  });

  app.post('/shorts/:id/review/:action', async (c) => c.json({ message: await reviewShort(c.env, c.req.param('action'), Number(c.req.param('id'))) }));

  app.post('/shorts/ideas', async (c) => {
    const r = await addIdea(c.env, (await json(c)).text);
    return r.ok ? c.json({ ok: true, idea: r.idea, duplicate: r.duplicate, ideas: await listIdeas(c.env, 'queued') }) : c.json({ ok: false, error: r.error }, 400);
  });

  app.post('/shorts/ideas/:id/drop', async (c) => {
    const ok = await dropIdea(c.env, Number(c.req.param('id')));
    return c.json({ ok, ideas: await listIdeas(c.env, 'queued') }, ok ? 200 : 404);
  });
}
