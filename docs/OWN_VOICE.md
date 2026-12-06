# KIRA's own permanent voice (v5.12: Kokoro)

One offline voice that runs on the phone itself (Kokoro-82M int8 with sherpa-onnx): no token, no server, no daily limit, no internet.
It has **4 Hindi voices** (hf_alpha, hf_beta, hm_omega, hm_psi) and English voices (af_heart, af_bella, bf_emma, am_michael, bm_george, ...). Pick them in Settings > KIRA ki awaaz: Hindi / English > KIRA ki apni awaaz. A Devanagari sentence is spoken with the Hindi pick, an English sentence with the English pick. Each AI persona (KIRA, Friday, Jarvis, Edith) has its own default pair until you pick yourself.

## The repository holds code only
The voice (about 150 MB), the engine libraries and Tts.kt are git-ignored. They are downloaded by `node scripts/setup-voice.mjs`:
- GitHub Actions does it by itself before every APK build (cached after the first one). Just push the code.
- Local build (Android Studio): `npm run voice:setup` once, then Build APK.
- `npm run voice:check` shows OK/MISSING, `npm run voice:clean` removes the voice, the engine and the Android build folders again.

## Engine must be 1.x
sherpa-onnx 2.x removed espeak-ng, which Hindi needs. The script is pinned to v1.13.8 (last 1.x). Do not change it unless you know why.

## How it works
- `OwnVoice.kt`: copies `assets/voice` to `Android/data/com.kira.app/files/voice/` on first start. An old single-voice pack (Piper/MMS) is replaced once by the built-in Kokoro pack; a Kokoro pack already there is never overwritten. Loads the model and warms it up in the background at app start.
- `SpeechPrep.kt`: numbers become words (Hindi/English, lakh/crore, times, OTP digit by digit), NSE/SIP/UPI are spelled, "Kira" is said "Keera" in English. Long answers are cut into short pieces (first piece shortest) so the first words come out early.
- `Speaker.kt`: pieces are made one after another on the phone while the one before plays, all written to ONE open AudioTrack (no gap between sentences); onDone fires only after the last sound has played. Said sentences are saved per voice and speed (150 files), so a repeated sentence is instant.
- `KokoroVoices.kt`: voice list and the persona pairing. `SherpaBridge` is the only file that touches the engine (stub when the engine is missing, so the app always builds).

## Limits (honest)
- Not run on a phone by the author. "Chalu + test" shows the real speed: a number below 1 means a sentence is made faster than it is spoken. Above 1 the voice stops between sentences on that phone; then use a phone voice or the server voice.
- Kokoro's own voice chart rates its Hindi voices lower than the best English ones. Listen to all four.
- English words inside a Hindi sentence are spoken by the Hindi voice. Unknown English words in an English sentence follow Hindi spelling rules (names like Zerodha are fine, odd words may sound Indian).
- Needs a few hundred MB of RAM while loaded (not measured).
- Live (Gemini Live conversation) has its own voice and is not covered.
