#!/usr/bin/env node
// KIRA own voice, one command:  npm run voice:setup      (check only:  npm run voice:check      remove everything again:  npm run voice:clean)
// Downloads KIRA's offline voice (Kokoro-82M int8: 4 Hindi + English voices) + the sherpa-onnx engine (arm64) and puts them where the Android build expects them:
//   android/app/src/main/assets/voice/                          the voice (goes inside the APK, copied to the phone on first start)
//   android/app/src/main/jniLibs/arm64-v8a/                     engine native libraries
//   android/app/src/sherpa/kotlin/com/k2fsa/sherpa/onnx/Tts.kt  engine Kotlin API (same release as the libraries)
// These three are in .gitignore on purpose: the repository stays small (code only). The GitHub Actions build runs this script itself before building the APK.
// Needs: Node 18+, internet, and `tar` on PATH (Windows 10/11, macOS and Linux have it).
// Optional: KIRA_VOICE_MODEL=<asset name from the sherpa-onnx "tts-models" release>.
// ENGINE VERSION: sherpa-onnx 2.x removed espeak-ng, which the voice needs for Hindi. This script therefore uses the newest 1.x engine (last one: v1.13.8). Override with KIRA_ENGINE_TAG=<tag>.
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
const DEFAULT_MODEL = 'kokoro-int8-multi-lang-v1_0.tar.bz2';
const ENGINE_TAG = 'v1.13.8'; // the last 1.x engine; its Tts.kt is downloaded from the same tag
const K2DIR = path.join(A, 'sherpa/kotlin/com/k2fsa');

/** The voice model: Kokoro int8 multi-language (Hindi voices hf_alpha, hf_beta, hm_omega, hm_psi + English). Anything else only when KIRA_VOICE_MODEL names it. */
export function pickModel(names, want = process.env.KIRA_VOICE_MODEL) {
  if (want) return names.find((n) => n === want || n === want + '.tar.bz2') ?? null;
  return names.find((n) => /^kokoro-int8-multi-lang-v1_0\.tar\.bz2$/.test(n)) ?? null;
}
/** Which files of the model go into the APK. For Kokoro only what Hindi + English need (about 144 MB instead of 330 MB; the sound is identical). */
export function keepVoiceFile(rel, kokoro) {
  const r = rel.replace(/\\/g, '/');
  if (/(^|\/)(test_wavs|MODEL_CARD|README\.md)(\/|$)/i.test(r)) return false;
  if (!kokoro) return true;
  if (/^dict(\/|$)/.test(r) || /\.fst$/.test(r) || /^lexicon-(gb-en|zh)\.txt$/.test(r)) return false; // Chinese and British-English helpers
  const m = r.match(/^espeak-ng-data\/([^/]+)_dict$/);
  if (m) return m[1] === 'en' || m[1] === 'hi'; // espeak-ng word lists of ~100 languages (ru alone is 8 MB): only English and Hindi
  return true;
}
/** Engine release to use: a 1.x tag (espeak-ng still inside), or exactly KIRA_ENGINE_TAG when given. */
export function engineTagOk(tag, want = process.env.KIRA_ENGINE_TAG) { return want ? tag === want : /^v1\./.test(tag); }
export function pickAndroid(names) { return names.find((n) => /^sherpa-onnx-v[\d.]+-android\.tar\.bz2$/.test(n)) ?? null; }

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
    ['Kokoro voices.bin', files.includes('voices.bin')],
    ['espeak-ng-data', files.includes('espeak-ng-data')],
    ['engine libs (arm64)', fs.existsSync(path.join(JNI, 'libsherpa-onnx-jni.so'))],
    ['engine Tts.kt', fs.existsSync(TTSKT)],
  ];
  for (const [n, ok] of rows) console.log(`${ok ? 'OK     ' : 'MISSING'} ${n}`);
  return rows.every((r) => r[1]);
}

/** Removes everything this script put in the project (voice, engine) and the Android build folders that hold copies of it. */
export function clean() {
  const gone = [VOICE, JNI, K2DIR, path.join(ROOT, 'android/app/build'), path.join(ROOT, 'android/build'), path.join(ROOT, 'android/.gradle'), path.join(ROOT, 'voice-pack.zip')];
  for (const d of gone) { const had = fs.existsSync(d); fs.rmSync(d, { recursive: true, force: true }); console.log(`${had ? 'removed ' : 'not there'} ${path.relative(ROOT, d)}`); }
  try { fs.rmdirSync(path.join(A, 'main/jniLibs')); } catch {}
}

async function main() {
  if (process.argv.includes('--check')) { process.exit(check() ? 0 : 1); }
  if (process.argv.includes('--clean')) { clean(); return; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kira-voice-'));
  try {
    console.log('1/3  KIRA voice (Kokoro: Hindi + English)');
    // Direct links, no GitHub API (the API refuses many calls from shared networks with "403 rate limit").
    const name = pickModel([DEFAULT_MODEL]) ?? (process.env.KIRA_VOICE_MODEL.endsWith('.tar.bz2') ? process.env.KIRA_VOICE_MODEL : process.env.KIRA_VOICE_MODEL + '.tar.bz2');
    console.log('   using', name);
    const mf = path.join(tmp, 'model.tar.bz2');
    await download(`https://github.com/${REPO}/releases/download/tts-models/${name}`, mf);
    untar(mf, path.join(tmp, 'm'));
    const src = firstDir(path.join(tmp, 'm'));
    fs.rmSync(VOICE, { recursive: true, force: true });
    const kokoro = fs.existsSync(path.join(src, 'voices.bin'));
    fs.cpSync(src, VOICE, { recursive: true, filter: (s) => { const rel = path.relative(src, s); return rel === '' || keepVoiceFile(rel, kokoro); } });
    if (!fs.readdirSync(VOICE).some((f) => f.endsWith('.onnx'))) throw new Error('The voice pack has no .onnx model');
    const mb = size(VOICE) / 1e6;
    console.log(`   voice folder: ${mb.toFixed(0)} MB`);
    console.log('   (these files are in .gitignore: do not commit them. GitHub Actions downloads them again for every APK build)');

    console.log('2/3  Engine (sherpa-onnx, Android arm64)');
    const tag = process.env.KIRA_ENGINE_TAG || ENGINE_TAG;
    if (!engineTagOk(tag)) throw new Error(`Engine ${tag} is not accepted: use a 1.x tag (2.x has no espeak-ng, the Hindi voice would stay silent). Try KIRA_ENGINE_TAG=${ENGINE_TAG}`);
    const asset = { name: `sherpa-onnx-${tag}-android.tar.bz2`, browser_download_url: `https://github.com/${REPO}/releases/download/${tag}/sherpa-onnx-${tag}-android.tar.bz2` };
    const rel = { tag_name: tag };
    console.log('   using', asset.name);
    const ef = path.join(tmp, 'engine.tar.bz2');
    await download(asset.browser_download_url, ef);
    untar(ef, path.join(tmp, 'e'));
    const jni = findDir(path.join(tmp, 'e'), 'jniLibs');
    const arm = jni && path.join(jni, 'arm64-v8a');
    if (!arm || !fs.existsSync(arm)) throw new Error('arm64-v8a libraries not found inside the engine file');
    fs.rmSync(JNI, { recursive: true, force: true });
    fs.cpSync(arm, JNI, { recursive: true, filter: (f) => !/README\.md$/i.test(f) });
    console.log('   libs:', fs.readdirSync(JNI).join(', '));

    console.log('3/3  Engine Kotlin API (Tts.kt)');
    fs.mkdirSync(path.dirname(TTSKT), { recursive: true });
    await download(`https://raw.githubusercontent.com/${REPO}/${rel.tag_name}/sherpa-onnx/kotlin-api/Tts.kt`, TTSKT);

    console.log('\nFinal check:');
    const ok = check();
    console.log(ok ? '\nAll set. Build the APK on this PC (Android Studio) or just push the code: GitHub Actions downloads the voice by itself (see docs/OWN_VOICE.md).' : '\nSomething is missing, see above.');
    process.exit(ok ? 0 : 1);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error('\nERROR:', e.message); process.exit(1); });
