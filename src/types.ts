export interface Env {
  // bindings
  DB: D1Database;
  VECTORIZE: VectorizeIndex;
  AI: Ai;
  ASSETS: Fetcher;
  // secrets
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  /** v5.14: free key from build.nvidia.com (NVIDIA NIM). Optional extra AI in the fallback chain. */
  NVIDIA_API_KEY?: string;
  /** v5.14: openrouter.ai key. Only ":free" models are used. Optional extra AI in the fallback chain. */
  OPENROUTER_API_KEY?: string;
  /** v5.14: secret for GET /health/deep (the GitHub watchdog). Without it that route answers 404. */
  WATCHDOG_KEY?: string;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  OWNER_CHAT_ID: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  TOKEN_ENC_KEY?: string;
  /** Optional (v5.0): a long secret (12+ characters) you type in the app to pair a device without Telegram. Set with: npx wrangler secret put SETUP_KEY */
  SETUP_KEY?: string;
  STOCKKY_BASE_URL?: string;
  KIRA_READ_KEY?: string;
  STOCK_WEBHOOK_SECRET?: string;
  FCM_SERVICE_ACCOUNT?: string;
  /** v5.16: shared secret the GitHub pipelines (Shorts, Jobs) send in the x-ingest-key header. 16+ characters. Without it /ingest/* answers 404. */
  INGEST_KEY?: string;
  /** v5.16: lets KIRA start the daily-Short workflow ("/short now"). GITHUB_TOKEN = fine-grained token with Actions: read and write on that repo; GITHUB_REPO = "owner/repo"; GITHUB_REF = branch (default main). */
  GITHUB_TOKEN?: string; GITHUB_REPO?: string; GITHUB_REF?: string;
  /** v5.17 Instagram (src/instagram/): the Instagram app id + secret from Meta App Dashboard > Instagram > API setup with Instagram login (only for the "Instagram se login" button; pasting a token needs just TOKEN_ENC_KEY). IG_GRAPH_VERSION optional, like v27.0. */
  META_APP_ID?: string; META_APP_SECRET?: string; IG_GRAPH_VERSION?: string;
  /** v5.24 weekly lucky draw (docs/LUCKY_DRAW.md): the website address (https, no path; default https://scaleara.in) and the shared secret that is also the website's KIRA_KEY (20+ characters). */
  SCALEARA_URL?: string; SCALEARA_KEY?: string;
  MODEL_LIVE?: string;
  /** v5.11 YouTube quota (see src/google/ytquota.ts): YT_QUOTA_MODE=legacy only for a project still on the old single bucket; YT_SEARCH_DAILY / YT_UPLOAD_DAILY if Google raised those limits for the project (default 100 each). */
  YT_QUOTA_MODE?: string; YT_SEARCH_DAILY?: string; YT_UPLOAD_DAILY?: string;
  MODEL_IMAGE?: string; // Gemini image model for the YouTube tab's AI pictures (default gemini-3.1-flash-image, falls back to gemini-2.5-flash-image)
  LIVE_TOOLSET?: string; // "all" (default) or "core": fewer tools declared to Live voice
  MODEL_TTS?: string;
  CF_CHAT_MODEL?: string; // optional: Workers AI chat model(s), comma separated, tried in order (v5.14; default list in src/ai/provider.ts)
  NVIDIA_MODEL?: string; NVIDIA_DAILY_CAP?: string; // v5.14: comma separated models; calls/day
  OPENROUTER_MODEL?: string; OPENROUTER_DAILY_CAP?: string; // v5.14: comma separated ":free" models; calls/day (free plan ~50/day)
  CF_DAILY_CAP?: string;
  /** v5.6: 'default' = leave Gemini thinking as the model likes it. Anything else (or unset) = thinking off for the fast tier and a small budget for the reason tier, which makes answers start much sooner. */
  GEMINI_THINKING?: string;
  TTS_VOICE?: string;
  TTS_DAILY_CAP?: string; // v5.8.1: daily limit of server voices (default 300)
  TTS_VOICE_JARVIS?: string;
  TTS_VOICE_EDITH?: string;
  /** v5.10 optional web-search keys (both have free plans). Without them KIRA searches with DuckDuckGo, which needs no key. */
  TAVILY_API_KEY?: string;
  BRAVE_API_KEY?: string;
  WEB_DAILY_CAP?: string; // web answers per day (default 60)
  GOOGLE_TTS_KEY?: string; // v5.9: Google Cloud Text-to-Speech API key (Chirp 3 HD voices). Secret: wrangler secret put GOOGLE_TTS_KEY
  EDGE_CHROMIUM_VERSION?: string; // v5.13: only if Microsoft refuses Edge TTS (403): the current Edge version from edge://version
  CHIRP_MONTHLY_CAP?: string; // characters per month for Chirp voices (default 900000, the free part is 1 million)
  // vars (wrangler.jsonc)
  MODEL_REASON: string;
  MODEL_FAST: string;
  MODEL_FAST_ALT?: string; // v5.15: optional spare fast Gemini model, tried after MODEL_FAST
  GROQ_MODEL: string;
  EMBED_MODEL: string;
  EMBED_DIMS: string;
  AI_DAILY_CAP: string;
  GROQ_DAILY_CAP: string;
  MAX_FACTS: string;
  PUBLIC_URL: string;
  STOCKKY_KIRA_PREFIX: string;
}
