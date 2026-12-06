# v5.13: Edge TTS + Chirp 3 HD (server awaazein)

KIRA ki apni offline awaaz (Kokoro / sherpa) hata di gayi hai. Backup = phone ki awaaz. Server awaaz ke 3 raaste hain:

| Engine | Awaaz | Key | Kharcha |
|---|---|---|---|
| Gemini TTS | 30 awaazein | `GEMINI_API_KEY` (pehle se) | roz ki limit `TTS_DAILY_CAP` (300) |
| Chirp 3 HD | wahi 30 naam | `GOOGLE_TTS_KEY` | mahine ke 10 lakh character free (`CHIRP_MONTHLY_CAP` 9 lakh par rukta hai) |
| **Edge TTS** | hi-IN Swara (aurat), hi-IN Madhur (mard), en-IN Neerja, en-IN Prabhat | **koi key nahi** | free |

## Edge TTS
- Server `src/app/edge.ts` Microsoft ke Edge "Read aloud" se WebSocket par jud kar MP3 laata hai; phone `TtsAudio.kt` mein use PCM bana ke bajata hai.
- Anofficial raasta hai: Microsoft kabhi bhi badal/band kar sakta hai. Na chale to app phone ki awaaz par aa jaati hai.
- Agar `wrangler tail` mein `edge refused 403` dikhe: `wrangler.jsonc` > `vars` mein `"EDGE_CHROMIUM_VERSION": "<Edge ka naya version>"` daalo (Edge mein `edge://version` kholo, jaise `143.0.3650.75`), phir `npx wrangler deploy`.

## Chirp 3 HD: key kaise lein
1. console.cloud.google.com par project chuno (ya naya banao) aur **billing account jodo** (card chahiye; free limit ke andar paisa nahi katta).
2. APIs & Services > Library > **Cloud Text-to-Speech API** > Enable.
3. APIs & Services > Credentials > Create credentials > **API key**. Key ko restrict karo: API restrictions > sirf Cloud Text-to-Speech API.
4. `npx wrangler secret put GOOGLE_TTS_KEY` aur key paste karo. Phir `npx wrangler deploy`.
5. App: Settings > KIRA ki awaaz > Chirp 3 HD awaazein.


## v5.14.5: Sec-MS-GEC v2 (done)
- Microsoft wants `Sec-MS-GEC-Version=2-<chromium>` and a token `<16 hex CS64>-<64 hex SHA-256>`; the old plain SHA-256 token gets 403 on both hosts.
- SHA half = SHA-256 of `"Copyright (C) Microsoft Corporation. All rights reserved." + ticks + token`. CS64 half = port of `_cs64_digest` (rany2/edge-tts 7.3.1 `drm.py`), keyed by the first 8 digest bytes. Both in `src/app/edge.ts` (`secMsGec`).
- `test/v5_14_4.test.ts` holds 8 golden vectors produced by running the Python reference. If Microsoft changes the scheme again, regenerate them from the new `drm.py`.
- A 403 from both hosts blocks Edge for 10 minutes (`edgeBlocked`) so the app uses the phone voice at once. If 403 returns: check the Edge version (`EDGE_CHROMIUM_VERSION` var) and whether edge-tts has a newer `drm.py`.
