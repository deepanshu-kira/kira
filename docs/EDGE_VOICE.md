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


## v5.14.4: Sec-MS-GEC v2 (status)
- Microsoft now wants `Sec-MS-GEC-Version=2-<chromium>` and a token shaped `<16 hex CS64>-<64 hex SHA-256>`. The v1 token (plain SHA-256) gets 403 on both hosts, so changing EDGE_CHROMIUM_VERSION does not help.
- Done: the SHA-256 half = SHA-256 of `"Copyright (C) Microsoft Corporation. All rights reserved." + ticks + token` (`secMsGecV2Sha` in src/app/edge.ts, pinned to the published vectors in test/v5_14_4.test.ts).
- Not done: the 16-hex CS64 half. Needs `src/edge_tts/drm.py` (`_cs64_digest`) from rany2/edge-tts 7.3.1. Reference vectors: 1791888000 -> 492D7694A183A45E, 1729900000 -> 8350A5B1232C2B03.
- Until then a 403 blocks Edge for 10 minutes (`edgeBlocked`), so the app uses the phone voice immediately instead of waiting on two refused handshakes per sentence.
