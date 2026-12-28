import { getSetting } from '../db.ts';
import type { Hono } from 'hono';
import type { Env } from '../types.ts';
import { alertMin, applyAll, getJob, isStatus, jobCounts, listJobs, setStatus, setStatusMany } from '../jobs/store.ts';
import { getQueue, listShorts, streak, todaysShort } from '../shorts/store.ts';
import { dispatchConfigured, triggerShort } from '../shorts/dispatch.ts';
import { triggerJobFinder } from '../jobs/dispatch.ts';
import { autoAppliedToday, autoPreview, getAutoApply, saveAutoApply } from '../jobs/autoapply.ts';
import { applyRoute, PLATFORMS } from '../jobs/platforms.ts';
import { autoMissing, autoNowActive, getAutoResult, resultText, runAutoNow } from '../jobs/autorun.ts';
import { loadResumeFile } from '../jobs/resumefile.ts';
import { loadProfile } from '../jobs/profile.ts';
import { dropSession, isSite, listSessions, saveCookiePaste, SESSION_SITES, sessionDetails } from '../jobs/sessions.ts';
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

const lockedReq = (c: any, b: any = {}) => !!b.locked || c.req.header('x-kira-locked') === '1' || c.req.query('locked') === '1';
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
  app.post('/jobs/auto-apply/run', async (c) => { const b = await json(c); if (lockedReq(c, b)) return c.json({ error: 'Phone lock hai. Unlock karke dobara try karo.' }, 403); const r = await runAutoNow(c.env, Date.now(), b.dry === true); return c.json({ ...r, ...(await autoView(c)) }, r.ok ? 200 : 422); });
  // "Ab kya hoga": every best NEW job with what auto apply would do (nothing is changed)
  app.get('/jobs/auto-apply/preview', async (c) => c.json(await autoPreview(c.env, Number(c.req.query('limit')) || 25)));
  app.post('/jobs/auto-apply', async (c) => {
    const b = await json(c);
    if (lockedReq(c, b)) return c.json({ error: 'Phone lock hai. Unlock karke dobara try karo.' }, 403);
    await saveAutoApply(c.env, { enabled: typeof b.enabled === 'boolean' ? b.enabled : undefined, min: b.min, limit: b.limit, off: b.off, block: b.block, words: b.words });
    return c.json({ ok: true, ...(await autoView(c)) });
  });

  app.post('/jobs/sessions/delete', async (c) => { const b = await json(c); if (lockedReq(c, b)) return c.json({ error: 'Phone lock hai. Unlock karke dobara try karo.' }, 403); if (isSite(b.site)) await dropSession(c.env, b.site); return c.json({ ok: true, sessions: await listSessions(c.env) }); });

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

  // ---- v5.21 logins, platforms, details, stats. Anything that stores or removes a login needs an unlocked phone and Boss's own confirm.
  app.get('/jobs/platforms', async (c) => {
    const [sess, counts, cfg] = await Promise.all([sessionDetails(c.env), c.env.DB.prepare("SELECT source, apply_link, status FROM jobs WHERE status IN ('new','queued')").all<{ source: string; apply_link: string; status: string }>(), getAutoApply(c.env)]);
    const sites = sess.filter((s) => s.connected).map((s) => s.site);
    const per: Record<string, number> = {};
    for (const j of counts.results) { const r = applyRoute(j.apply_link, j.source, sites, cfg.off); per[r.platform || '-'] = (per[r.platform || '-'] ?? 0) + 1; }
    return c.json({ can_store: !!c.env.TOKEN_ENC_KEY, off: cfg.off, platforms: PLATFORMS.map((p) => ({ ...p, session: sess.find((s) => s.site === p.key) ?? null, waiting: per[p.key] ?? 0 })) });
  });
  app.post('/jobs/sessions/save', async (c) => {
    const b = await json(c);
    if (lockedReq(c, b)) return c.json({ error: 'Phone lock hai. Unlock karke dobara try karo.' }, 403);
    if (b.confirm !== true) return c.json({ error: 'Confirm nahi hua.' }, 400);
    if (!isSite(b.site)) return c.json({ error: 'Ye site login ke liye supported nahi hai.' }, 400);
    const r = await saveCookiePaste(c.env, b.site, b.cookies);
    return r.ok ? c.json({ ok: true, kept: r.kept, sessions: await sessionDetails(c.env) }) : c.json({ error: r.error }, 422);
  });
  app.get('/jobs/stats', async (c) => {
    const DAY = 86_400_000, now = Date.now();
    const [counts, bySource, daily, due] = await Promise.all([
      jobCounts(c.env),
      c.env.DB.prepare("SELECT source, COUNT(*) AS n, SUM(CASE WHEN status IN ('applied','replied','interview','offer') THEN 1 ELSE 0 END) AS applied, SUM(CASE WHEN status IN ('replied','interview','offer') THEN 1 ELSE 0 END) AS replies, ROUND(AVG(match_pct)) AS avg FROM jobs GROUP BY source ORDER BY n DESC LIMIT 20").all<{ source: string; n: number; applied: number; replies: number; avg: number }>(),
      c.env.DB.prepare('SELECT applied_at AS t, note FROM jobs WHERE applied_at>=?').bind(now - 14 * DAY).all<{ t: number; note: string }>(),
      c.env.DB.prepare("SELECT id,title,company,followup_at,status FROM jobs WHERE status IN ('applied','replied') AND followup_at IS NOT NULL AND followup_at<=? ORDER BY followup_at LIMIT 20").bind(now).all(),
    ]);
    const days: Record<string, { auto: number; hand: number }> = {};
    for (let i = 13; i >= 0; i--) days[istDateKey(new Date(now - i * DAY))] = { auto: 0, hand: 0 };
    for (const r of daily.results) { const k = istDateKey(new Date(r.t)); if (days[k]) days[k][r.note === 'auto applied' ? 'auto' : 'hand'] += 1; }
    const applied = counts.applied + counts.replied + counts.interview + counts.offer + counts.rejected;
    const replied = counts.replied + counts.interview + counts.offer;
    return c.json({ counts, applied_total: applied, reply_rate: applied ? Math.round((replied / applied) * 100) : 0, by_source: bySource.results, days: Object.entries(days).map(([day, v]) => ({ day, ...v })), followups_due: due.results });
  });
  app.get('/jobs/:id/detail', async (c) => {
    const j = await getJob(c.env, Number(c.req.param('id')));
    if (!j) return c.json({ error: 'job nahi mila' }, 404);
    const [sess, cfg] = await Promise.all([listSessions(c.env), getAutoApply(c.env)]);
    return c.json({ job: j, route: applyRoute(j.apply_link, j.source, sess.map((s) => s.site), cfg.off) });
  });
  app.post('/jobs/:id/note', async (c) => {
    const b = await json(c);
    if (lockedReq(c, b)) return c.json({ error: 'Phone lock hai. Unlock karke dobara try karo.' }, 403);
    const j = await getJob(c.env, Number(c.req.param('id')));
    if (!j) return c.json({ error: 'job nahi mila' }, 404);
    await c.env.DB.prepare('UPDATE jobs SET note=?, updated_at=? WHERE id=?').bind(String(b.note ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300), Date.now(), j.id).run();
    return c.json({ ok: true, job: await getJob(c.env, j.id) });
  });
  // follow-up reminder: { days: 1..60 } from now, or { days: 0 } to clear it
  app.post('/jobs/:id/followup', async (c) => {
    const b = await json(c);
    if (lockedReq(c, b)) return c.json({ error: 'Phone lock hai. Unlock karke dobara try karo.' }, 403);
    const j = await getJob(c.env, Number(c.req.param('id')));
    if (!j) return c.json({ error: 'job nahi mila' }, 404);
    const d = Math.round(Number(b.days));
    if (!Number.isFinite(d) || d < 0 || d > 60) return c.json({ error: 'days 0 se 60 ke beech likho' }, 400);
    await c.env.DB.prepare('UPDATE jobs SET followup_at=?, updated_at=? WHERE id=?').bind(d ? Date.now() + d * 86_400_000 : null, Date.now(), j.id).run();
    return c.json({ ok: true, job: await getJob(c.env, j.id) });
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
      slots: ((await getSetting(c.env, 'shorts_slots')) || '13:00,19:00').split(',').map((x) => x.trim()).filter(Boolean),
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
