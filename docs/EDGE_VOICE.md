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
