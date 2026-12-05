import type { Hono } from 'hono';
import type { Env } from '../types.ts';
import { addUsage, audit, isStopped } from '../db.ts';
import { AIUnavailable } from '../ai/provider.ts';
import { friendlyError, ToolRefusal } from '../tools/errors.ts';
import { cleanMeta, startUpload, uploadQuotaError, videoSnippet } from '../google/youtube.ts';
import { gget } from '../google/client.ts';
import { executeTool } from '../tools/exec.ts';
import { analyzeFile, analyzeFrames, analyzeYoutube, loadAnalysis, storyboard, MAX_FILE_BYTES } from '../ai/ytvideo.ts';
import { analyticsReport, channelInfo, myUploads, myPlaylists, setThumbnail, THUMB_MAX_BYTES, videoComments, videoIdFrom } from '../google/ytx.ts';

// v5.2 YouTube tab of the dashboard (the same server also serves the PWA inside the app). Every route needs the device token (set in routes.ts).
// Reads and AI drafts run at once. Anything that changes the channel goes through executeTool, so it is an approval card (or Autopilot where Boss allowed it).
type App = Hono<{ Bindings: Env; Variables: { dev: string } }>;
const LOCKED_MSG = 'Phone lock hai. Unlock karke dobara try karo.';
const AI_DOWN = 'AI abhi available nahi hai, thodi der baad try karo.';
const json = async (c: any): Promise<any> => (await c.req.json().catch(() => null)) ?? {};

/** Tools the dashboard may ask for. Each one is still validated by its own schema and still needs approval (all are L2). */
export const YT_ACT_TOOLS = new Set([
  'youtube_apply_seo', 'youtube_update', 'youtube_set_privacy', 'youtube_schedule', 'youtube_playlist_create', 'youtube_playlist_add', 'youtube_playlist_remove', 'youtube_comment_post',
  'youtube_reply', 'youtube_reply_batch', 'youtube_comment_moderate', 'youtube_comment_delete', 'youtube_caption_upload', 'youtube_channel_update', 'youtube_video_delete',
]);

const fail = (c: any, e: unknown, fallback: string) => c.json({ error: e instanceof AIUnavailable ? AI_DOWN : (friendlyError(e) ?? fallback) }, e instanceof ToolRefusal ? 422 : 502);

export function mountYoutube(app: App): void {
  // channel numbers + newest videos + analytics text, for the tab's first screen (about 4 quota units)
  app.get('/yt/overview', async (c) => {
    const days = Math.min(90, Math.max(7, Number(c.req.query('days')) || 28));
    const [ch, vs, an, pl] = await Promise.allSettled([channelInfo(c.env), myUploads(c.env, 15), analyticsReport(c.env, days), myPlaylists(c.env)]);
    const err = (r: PromiseSettledResult<unknown>) => (r.status === 'rejected' ? (friendlyError(r.reason) ?? 'nahi mila') : null);
    return c.json({
      channel: ch.status === 'fulfilled' ? ch.value : null, channel_error: err(ch),
      videos: vs.status === 'fulfilled' ? vs.value : [], videos_error: err(vs),
      analytics: an.status === 'fulfilled' ? an.value : null, analytics_error: err(an),
      playlists: pl.status === 'fulfilled' ? pl.value : [],
    });
  });

  app.get('/yt/comments', async (c) => {
    const id = videoIdFrom(c.req.query('video_id'));
    if (!id) return c.json({ error: 'video id galat hai' }, 400);
    try { return c.json({ items: await videoComments(c.env, id, 25, 'time') }); } catch (e) { return fail(c, e, 'Comments nahi mile.'); }
  });

  // Upload from this browser. Like the thumbnail button this is Boss's own click (he confirms the exact text on screen, no AI in between);
  // youtube_upload asked for by the AI still needs an approval card. The server only opens the session: the video bytes go browser -> YouTube.
  app.post('/yt/upload-start', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    if (b.confirm !== true) return c.json({ error: 'Upload confirm nahi hua.' }, 400);
    const m = cleanMeta({ title: b.title, description: b.description, tags: b.tags, kind: b.kind });
    if (!m.title) return c.json({ error: 'Title chahiye.' }, 400);
    const privacy = String(b.privacy ?? 'private');
    if (!['private', 'unlisted', 'public'].includes(privacy)) return c.json({ error: 'Privacy galat hai.' }, 400);
    let publishAt = '';
    if (b.publish_at) {
      const t = Date.parse(String(b.publish_at));
      if (!Number.isFinite(t) || t < Date.now() + 5 * 60_000) return c.json({ error: 'Schedule ka samay kam se kam 5 minute aage ka hona chahiye.' }, 400);
      publishAt = new Date(t).toISOString();
    }
    const size = Number(b.size), mime = String(b.mime ?? '');
    if (!Number.isSafeInteger(size) || size <= 0) return c.json({ error: 'Video file nahi mili.' }, 400);
    if (!/^video\/[\w.+-]{1,30}$/.test(mime)) return c.json({ error: 'Ye video file nahi lag rahi.' }, 400);
    const q = await uploadQuotaError(c.env);
    if (q) return c.json({ error: q }, 429);
    try {
      const url = await startUpload(c.env, m, privacy, size, mime, { publishAt, madeForKids: b.made_for_kids === true, categoryId: /^\d{1,2}$/.test(String(b.category_id ?? '')) ? String(b.category_id) : '', origin: new URL(c.req.url).origin });
      await audit(c.env, 'youtube_upload', 'L2', 'ok', `owner-click ${publishAt ? 'scheduled' : privacy}`);
      return c.json({ url });
    } catch (e) { return fail(c, e, 'Upload shuru nahi ho paya.'); }
  });

  // Exact current text for the hand-edit forms (no AI). Not the cleaned copy used elsewhere: saving that back would change the live text.
  app.get('/yt/raw', async (c) => {
    const id = videoIdFrom(c.req.query('video_id'));
    if (!id) return c.json({ error: 'video id galat hai' }, 400);
    try {
      const sn = await videoSnippet(c.env, id);
      if (!sn) return c.json({ error: 'Ye video nahi mili.' }, 404);
      return c.json({ title: String(sn.title ?? ''), description: String(sn.description ?? ''), tags: (sn.tags ?? []).map(String) });
    } catch (e) { return fail(c, e, 'Video ka text nahi mila.'); }
  });

  app.get('/yt/channel-raw', async (c) => {
    try {
      const d = await gget(c.env, 'https://www.googleapis.com/youtube/v3/channels?part=brandingSettings&mine=true');
      await addUsage(c.env, 'yt_units', 1);
      const ch = d.items?.[0]?.brandingSettings?.channel;
      if (!ch) return c.json({ error: 'Channel nahi mila.' }, 404);
      return c.json({ description: String(ch.description ?? ''), keywords: String(ch.keywords ?? '') });
    } catch (e) { return fail(c, e, 'Channel ka text nahi mila.'); }
  });

  // 1) a public video, watched through its link
  app.post('/yt/analyze', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    const id = videoIdFrom(b.video ?? b.url);
    if (!id) return c.json({ error: 'YouTube link ya video id chahiye.' }, 400);
    try { const r = await analyzeYoutube(c.env, id, String(b.note ?? '')); return c.json({ id: r.id, draft: r.a, text: r.text }); }
    catch (e) { return fail(c, e, 'Video analyze nahi ho payi.'); }
  });

  // 2) frames cut in the browser: works for a video of any size, but no sound
  app.post('/yt/analyze-frames', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    const frames = Array.isArray(b.frames) ? b.frames.map((f: any) => ({ mime: String(f?.mime ?? ''), b64: String(f?.data ?? '') })) : [];
    try {
      const r = await analyzeFrames(c.env, { frames, durationSec: Number(b.duration) || 0, times: Array.isArray(b.times) ? b.times.map(Number).filter(Number.isFinite) : [], name: String(b.name ?? 'video'), note: String(b.note ?? '') });
      return c.json({ id: r.id, draft: r.a, text: r.text });
    } catch (e) { return fail(c, e, 'Frames analyze nahi ho paye.'); }
  });

  // 3) the real video file (raw body, up to 90 MB), streamed to Gemini so KIRA also hears the audio
  app.post('/yt/analyze-file', async (c) => {
    if (c.req.header('x-kira-locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    const size = Number(c.req.header('content-length'));
    const body = c.req.raw.body;
    if (!body) return c.json({ error: 'Video file nahi mili.' }, 400);
    if (size > MAX_FILE_BYTES) return c.json({ error: 'Video 90 MB se badi hai. Frames wala tareeka use karo.' }, 413);
    let note = '', name = 'video';
    try { note = decodeURIComponent(c.req.header('x-note') ?? ''); name = decodeURIComponent(c.req.header('x-file-name') ?? 'video'); } catch { /* bad header text: ignore */ }
    try { const r = await analyzeFile(c.env, body, size, String(c.req.header('x-file-mime') ?? ''), name, note); return c.json({ id: r.id, draft: r.a, text: r.text }); }
    catch (e) { return fail(c, e, 'Video analyze nahi ho payi.'); }
  });

  // scene list for the in-browser video maker (draft only; nothing is rendered or posted here)
  app.post('/yt/storyboard', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    const topic = String(b.topic ?? '').trim();
    if (!topic) return c.json({ error: 'Video kis topic par banani hai, likho.' }, 400);
    try { return c.json(await storyboard(c.env, { topic, short: b.kind !== 'video' })); }
    catch (e) { return fail(c, e, 'Storyboard nahi ban paya.'); }
  });

  // SEO rewrite of a video that is already on the channel
  app.post('/yt/seo', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const id = videoIdFrom(b.video_id);
    if (!id) return c.json({ error: 'video id galat hai' }, 400);
    const r = await executeTool(c.env, 'studio_seo_audit', { video_id: id, note: b.note }, 'owner', { locked: false });
    if (!r.ok) return c.json({ error: r.text }, 422);
    const draftId = /Draft id: (\w+)/.exec(r.text)?.[1] ?? '';
    return c.json({ id: draftId, draft: draftId ? await loadAnalysis(c.env, draftId) : null, text: r.text });
  });

  // put a draft (or Boss's own edited text) on a video: always an approval card
  app.post('/yt/apply', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const id = videoIdFrom(b.video_id);
    if (!id) return c.json({ error: 'video id galat hai' }, 400);
    const edited = b.title !== undefined || b.description !== undefined || b.tags !== undefined;
    const r = edited
      ? await executeTool(c.env, 'youtube_update', { video_id: id, title: b.title, description: b.description, tags: b.tags, category_id: b.category_id }, 'owner', {})
      : await executeTool(c.env, 'youtube_apply_seo', { video_id: id, draft_id: b.draft_id, title_no: b.title_no, chapters: b.chapters }, 'owner', {});
    return c.json({ say: r.text, pending: r.pending ? [r.pending] : [] }, r.ok ? 200 : 422);
  });

  // generic approval-card maker for the tab's buttons (moderate, schedule, playlist ...)
  app.post('/yt/act', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const tool = String(b.tool ?? '');
    if (!YT_ACT_TOOLS.has(tool)) return c.json({ error: 'ye kaam yahan se nahi ho sakta' }, 400);
    const r = await executeTool(c.env, tool, b.args, 'owner', {});
    return c.json({ say: r.text, pending: r.pending ? [r.pending] : [] }, r.ok ? 200 : 422);
  });

  // Thumbnail: Boss pressed the button on a picture he just made, so this is his own click (no AI in between). JPG/PNG up to 2 MB.
  app.post('/yt/thumbnail', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    const id = videoIdFrom(b.video_id);
    const data = String(b.data ?? '');
    if (!id) return c.json({ error: 'video id galat hai' }, 400);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length > Math.ceil((THUMB_MAX_BYTES * 4) / 3) + 8) return c.json({ error: 'Thumbnail ka data sahi nahi ya 2 MB se bada hai.' }, 413);
    try {
      const bin = atob(data), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await setThumbnail(c.env, id, String(b.mime ?? ''), bytes);
      await audit(c.env, 'youtube_thumbnail', 'L2', 'ok', `owner-click ${id}`);
      return c.json({ ok: true, text: 'Thumbnail laga diya.' });
    } catch (e) { return fail(c, e, 'Thumbnail nahi lag paya.'); }
  });
}