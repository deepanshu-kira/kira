#!/usr/bin/env bash
# KIRA own voice: run this on your COMPUTER (needs curl, tar, zip). It builds two things:
#   voice-pack.zip  -> a Hindi voice model for the phone (host it at any https link, or copy the unzipped files to Android/data/com.kira.app/files/voice/)
#   engine files    -> copied into android/ so the next APK has the offline engine (sherpa-onnx)
# Names/versions below come from https://github.com/k2-fsa/sherpa-onnx/releases : open the page once and change MODEL / SHERPA_VER if a name is gone.
set -euo pipefail
MODEL="${1:-kokoro-int8-multi-lang-v1_0}"   # Kokoro: 4 Hindi + English voices (v1_0 is the one with Hindi). The old vits-piper-hi_IN-* / vits-mms-hin packs also still work
SHERPA_VER="${SHERPA_VER:-1.13.8}"   # engine version: keep it 1.x (2.x removed espeak-ng, Piper voices stay silent there)
BASE="https://github.com/k2-fsa/sherpa-onnx/releases/download"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
W="$(mktemp -d)"; cd "$W"

echo "== 1/3 voice model: $MODEL"
curl -fL "$BASE/tts-models/$MODEL.tar.bz2" -o model.tar.bz2
tar xjf model.tar.bz2
( cd "$MODEL" && rm -rf dict test_wavs *.fst lexicon-gb-en.txt lexicon-zh.txt README.md 2>/dev/null; [ -d espeak-ng-data ] && find espeak-ng-data -maxdepth 1 -name "*_dict" ! -name en_dict ! -name hi_dict -delete; zip -qr "$ROOT/voice-pack.zip" . )
echo "   -> $ROOT/voice-pack.zip"

echo "== 2/3 engine native libraries (arm64)"
curl -fL "$BASE/v$SHERPA_VER/sherpa-onnx-v$SHERPA_VER-android.tar.bz2" -o android.tar.bz2
tar xjf android.tar.bz2
mkdir -p "$ROOT/android/app/src/main/jniLibs"
cp -r jniLibs/arm64-v8a "$ROOT/android/app/src/main/jniLibs/"
ls "$ROOT/android/app/src/main/jniLibs/arm64-v8a"

echo "== 3/3 engine Kotlin API (Tts.kt)"
D="$ROOT/android/app/src/sherpa/kotlin/com/k2fsa/sherpa/onnx"; mkdir -p "$D"
curl -fL "https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/v$SHERPA_VER/sherpa-onnx/kotlin-api/Tts.kt" -o "$D/Tts.kt"

echo
echo "Done. Next: build the APK again (Android Studio / GitHub Action), host voice-pack.zip at an https link,"
echo "then in KIRA: Settings > 'Apni awaaz: pack download / status' > paste the link > Download."
