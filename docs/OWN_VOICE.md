# KIRA's own permanent voice (v5.8.2)

One voice that never changes. It runs on the phone itself (neural Hindi text-to-speech, sherpa-onnx): no token, no server, no daily limit, no internet.

## Set it up (VS Code terminal, in the project folder)
```
npm install
npm run voice:setup      # downloads the Hindi voice + engine and puts them in place (needs internet, Node 18+, tar)
npm run voice:check      # shows OK/MISSING for the 4 pieces
npm run deploy           # server (adds TTS_DAILY_CAP support)
```
Then build the APK (the voice is built into it, so there is no link or download step on the phone):
- GitHub Actions: `git add -A && git commit -m "own voice" && git push`, then download the APK from the Actions run (workflow "Build KIRA APK"). If `voice:setup` warned about a file over 100 MB, run the `git lfs` lines it printed first.
- or Android Studio: open `android/`, Build > Build APK.

Install the APK. On the first start KIRA copies the voice to the phone and switches "KIRA ki apni awaaz (offline)" ON by herself (Settings can turn it off). Test: Settings > "Apni awaaz: pack download / status" > "Chalu + test".

## IMPORTANT: engine must be 1.x (v1.13.8 or older)
sherpa-onnx 2.x removed espeak-ng, so a Piper voice (Priyamvada, Pratham, Rohan) cannot speak with a 2.x engine: it fails with "phoneme_codepoints is empty, no lexicon, and no frontend available". `npm run voice:setup` now picks the newest 1.x engine by itself. If you set up the voice earlier and KIRA says "apni awaaz taiyaar nahi", run `npm run voice:setup` again (or the GitHub workflow "Voice setup (engine 1.x)") and build a new APK.

## How it works
- `scripts/setup-voice.mjs` picks a Hindi voice (female Piper voice if the sherpa-onnx release has one, else Meta MMS Hindi), the Android arm64 engine, and the matching `Tts.kt`.
- `OwnVoice.kt` copies `assets/voice` to `Android/data/com.kira.app/files/voice/` on first start (never over a voice that is already there), makes each sentence on the phone and plays it.
- Light emotion per sentence: question = a little higher, "!" and happy words = brighter and quicker, "..." and sorry words = softer and slower, plus short pauses.
- `SherpaBridge` is the only file that touches the engine. Gradle builds the real one if the engine files exist, otherwise a stub, so the app always builds. A voice pack can still be downloaded from a .zip link in Settings.

## Limits (honest)
- Emotion is light; real emotion needs the cloud voice (which can change when quota ends).
- A Devanagari-only model (MMS) is silent on English words: an English-only sentence goes to the phone's voice. A Piper Hindi pack has espeak data and handles it.
- Live (Gemini Live conversation) has its own voice and is not covered.
- Not run on a device by the author: engine API names follow sherpa-onnx's Kotlin API. If the build fails on `OfflineTts...`, adjust only `SherpaBridge.kt`.
