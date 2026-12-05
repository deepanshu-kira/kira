#!/usr/bin/env node
// KIRA own voice, one command:  npm run voice:setup      (check only:  npm run voice:check)
// Downloads a Hindi voice model + the sherpa-onnx engine (arm64) and puts them where the Android build expects them:
//   android/app/src/main/assets/voice/                          the voice (goes inside the APK, copied to the phone on first start)
//   android/app/src/main/jniLibs/arm64-v8a/                     engine native libraries
//   android/app/src/sherpa/kotlin/com/k2fsa/sherpa/onnx/Tts.kt  engine Kotlin API (same release as the libraries)
// Needs: Node 18+, internet, and `tar` on PATH (Windows 10/11, macOS and Linux have it).
// Optional: KIRA_VOICE_MODEL=<asset name from the sherpa-onnx "tts-models" release>, GITHUB_TOKEN=<token> (only if GitHub rate-limits you).
// ENGINE VERSION: sherpa-onnx 2.x removed espeak-ng, so Piper voices (like Hindi Priyamvada) no longer speak with it ("phoneme_codepoints is empty, no lexicon, and no frontend available").
// This script therefore uses the newest 1.x engine (last one: v1.13.8). Override with KIRA_ENGINE_TAG=<tag>.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const A = path.join(ROOT, 'android/app/src');
const VOICE = path.join(A, 'main/assets/voice');
const JNI = path.join(A, 'main/jniLibs/arm64-v8a');
const TTSKT = path.join(A, 'sherpa/kotlin/com/k2fsa/sherpa/onnx/Tts.kt');
const REPO = 'k2-fsa/sherpa-onnx';

/** Best Hindi voice among the release's files: a female Piper voice first, then any Piper Hindi voice, then Meta MMS Hindi. */
export function pickModel(names, want = process.env.KIRA_VOICE_MODEL) {
  if (want) return names.find((n) => n === want || n === want + '.tar.bz2') ?? null;
  const prefs = [/^vits-piper-hi_IN-priyamvada-medium\.tar\.bz2$/, /^vits-piper-hi_IN-priyamvada.*\.tar\.bz2$/, /^vits-piper-hi_IN-pratham-medium\.tar\.bz2$/, /^vits-piper-hi_IN-.*\.tar\.bz2$/, /^vits-mms-hin\.tar\.bz2$/];
  for (const re of prefs) { const hit = names.find((n) => re.test(n)); if (hit) return hit; }
  return null;
}
/** Engine release to use: a 1.x tag (espeak-ng still inside), or exactly KIRA_ENGINE_TAG when given. */
export function engineTagOk(tag, want = process.env.KIRA_ENGINE_TAG) { return want ? tag === want : /^v1\./.test(tag); }
export function pickAndroid(names) { return names.find((n) => /^sherpa-onnx-v[\d.]+-android\.tar\.bz2$/.test(n)) ?? null; }

const headers = () => ({ 'User-Agent': 'kira-voice-setup', Accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) });
async function gh(p) { const r = await fetch(`https://api.github.com/${p}`, { headers: headers() }); if (!r.ok) throw new Error(`GitHub ${r.status} for ${p}`); return r.json(); }
async function assetsOf(release) {
  const out = [];
  for (let page = 1; page < 20; page++) { const a = await gh(`repos/${REPO}/releases/${release.id}/assets?per_page=100&page=${page}`); out.push(...a); if (a.length < 100) break; }
  return out;
}
async function download(url, file) {
  const r = await fetch(url, { headers: { 'User-Agent': 'kira-voice-setup' }, redirect: 'follow' });
  if (!r.ok || !r.body) throw new Error(`Download failed (${r.status}): ${url}`);
  const total = Number(r.headers.get('content-length') || 0); let got = 0, shown = 0;
  const src = Readable.fromWeb(r.body);
  src.on('data', (c) => { got += c.length; if (got - shown > 5e6) { shown = got; process.stdout.write(`\r   ${(got / 1e6).toFixed(0)}${total ? '/' + (total / 1e6).toFixed(0) : ''} MB   `); } });
  await pipeline(src, fs.createWriteStream(file));
  process.stdout.write('\r   done                    \n');
}
function untar(file, into) {
  fs.mkdirSync(into, { recursive: true });
  try { execFileSync('tar', ['xjf', file, '-C', into], { stdio: 'inherit' }); }
  catch { throw new Error('Could not unpack .tar.bz2 with `tar`. Install it (Windows 10/11 has it; otherwise install 7-Zip/Git Bash) and run again.'); }
}
function firstDir(d) { const e = fs.readdirSync(d, { withFileTypes: true }).find((x) => x.isDirectory()); return e ? path.join(d, e.name) : d; }
function findDir(d, name) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (!e.isDirectory()) continue; const p = path.join(d, e.name); if (e.name === name) return p; const r = findDir(p, name); if (r) return r; }
  return null;
}
function size(d) { let n = 0; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); n += e.isDirectory() ? size(p) : fs.statSync(p).size; } return n; }

export function check() {
  const files = fs.existsSync(VOICE) ? fs.readdirSync(VOICE) : [];
  const rows = [
    ['voice model (.onnx)', files.some((f) => f.endsWith('.onnx'))],
    ['voice tokens.txt', files.includes('tokens.txt')],
    ['engine libs (arm64)', fs.existsSync(path.join(JNI, 'libsherpa-onnx-jni.so'))],
    ['engine Tts.kt', fs.existsSync(TTSKT)],
  ];
  for (const [n, ok] of rows) console.log(`${ok ? 'OK     ' : 'MISSING'} ${n}`);
  return rows.every((r) => r[1]);
}

async function main() {
  if (process.argv.includes('--check')) { process.exit(check() ? 0 : 1); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kira-voice-'));
  try {
    console.log('1/3  Hindi voice model');
    const ttsRel = await gh(`repos/${REPO}/releases/tags/tts-models`);
    const ttsAssets = await assetsOf(ttsRel);
    const name = pickModel(ttsAssets.map((a) => a.name));
    if (!name) throw new Error('No Hindi voice found in the sherpa-onnx "tts-models" release. Open https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models, find a Hindi one and run:  KIRA_VOICE_MODEL=<name> npm run voice:setup');
    console.log('   using', name);
    const mf = path.join(tmp, 'model.tar.bz2');
    await download(ttsAssets.find((a) => a.name === name).browser_download_url, mf);
    untar(mf, path.join(tmp, 'm'));
    const src = firstDir(path.join(tmp, 'm'));
    fs.rmSync(VOICE, { recursive: true, force: true });
    fs.cpSync(src, VOICE, { recursive: true, filter: (s) => !/(^|[\\/])(test_wavs|MODEL_CARD|README\.md)$/i.test(s) });
    if (!fs.readdirSync(VOICE).some((f) => f.endsWith('.onnx'))) throw new Error('The voice pack has no .onnx model');
    const mb = size(VOICE) / 1e6;
    console.log(`   voice folder: ${mb.toFixed(0)} MB`);
    const big = fs.readdirSync(VOICE).filter((f) => fs.statSync(path.join(VOICE, f)).size > 95e6);
    if (big.length) console.log(`   NOTE: ${big.join(', ')} is over GitHub's 100 MB file limit. If you build with GitHub Actions run once:\n         git lfs install && git lfs track "android/app/src/main/assets/voice/*.onnx" && git add .gitattributes\n         (or build the APK on your PC with Android Studio instead).`);

    console.log('2/3  Engine (sherpa-onnx, Android arm64)');
    let rel = null, asset = null;
    const releases = [];
    for (let page = 1; page <= 8; page++) { const p = await gh(`repos/${REPO}/releases?per_page=50&page=${page}`); releases.push(...p); if (p.length < 50) break; }
    for (const r of releases) { if (r.draft || r.prerelease || !engineTagOk(r.tag_name)) continue; const all = await assetsOf(r); const n = pickAndroid(all.map((a) => a.name)); if (n) { rel = r; asset = all.find((a) => a.name === n); break; } }
    if (!rel) throw new Error('No 1.x Android engine file found in sherpa-onnx releases (2.x cannot run Piper voices). Try KIRA_ENGINE_TAG=v1.13.8. See https://github.com/k2-fsa/sherpa-onnx/releases');
    console.log('   using', asset.name, `(${rel.tag_name})`);
    const ef = path.join(tmp, 'engine.tar.bz2');
    await download(asset.browser_download_url, ef);
    untar(ef, path.join(tmp, 'e'));
    const jni = findDir(path.join(tmp, 'e'), 'jniLibs');
    const arm = jni && path.join(jni, 'arm64-v8a');
    if (!arm || !fs.existsSync(arm)) throw new Error('arm64-v8a libraries not found inside the engine file');
    fs.rmSync(JNI, { recursive: true, force: true });
    fs.cpSync(arm, JNI, { recursive: true });
    console.log('   libs:', fs.readdirSync(JNI).join(', '));

    console.log('3/3  Engine Kotlin API (Tts.kt)');
    fs.mkdirSync(path.dirname(TTSKT), { recursive: true });
    await download(`https://raw.githubusercontent.com/${REPO}/${rel.tag_name}/sherpa-onnx/kotlin-api/Tts.kt`, TTSKT);

    console.log('\nFinal check:');
    const ok = check();
    console.log(ok ? '\nAll set. Next: npm run deploy  (server) and build/push the APK (see docs/OWN_VOICE.md).' : '\nSomething is missing, see above.');
    process.exit(ok ? 0 : 1);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error('\nERROR:', e.message); process.exit(1); });
