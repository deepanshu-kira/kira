# KIRA — Code review, improvements done, and what to add next

## Already strong
- Multi-provider failover (Gemini / Groq / Workers AI)
- Fast intents (no AI for common life ops)
- Vector + FTS memory
- Specialist agent routing
- Offline Android brain + web offline-first voice
- Approval gates for sensitive actions
- Dashboard multi-AI (Friday / Jarvis / Edith)

## Implemented in this Smart v4 pack
| Area | Change |
|------|--------|
| Reasoning | Complexity score, 8-step budget, reflection pass, history compression |
| Memory | Hybrid re-rank search |
| Cost/speed | Short-prompt cache, offline TTS default |
| Planning | skill_step_plan |
| Dashboard | Multi-AI home, premium animations, Settings AI picker, TTS mode, mic pulse, palette AI switch |
| UX | Persona-aware chat welcome, richer orbs |

## What you can still improve (priority order)

### P0 — Highest impact
1. **Server-side persona** — Send `X-Kira-Persona: friday|jarvis|edith` from dashboard; agent system prompt switches tone/tools bias.
2. **Eval suite** — 50–100 fixed Hindi/Hinglish cases (portfolio, bill, reminder, compare, multi-step). Track tool accuracy + language quality after each deploy.
3. **Conversation summaries table** — Persist compressed history in D1 so memory survives across sessions, not only one request.

### P1 — Professional polish
4. **True multi-agent debate** — For hard questions, run scout + general in parallel and synthesise (budget-capped).
5. **Feedback button** — “Yeh jawab galat tha” → store miss → weekly review.
6. **Smarter quota** — Daily token/call budget UI + auto-downgrade to fast model when 80% used.
7. **Streaming replies** — Token stream to dashboard for “typing” feel (Workers + SSE).

### P2 — Product features to add
8. **Daily briefing card** on Home (calendar + tasks + market one-liner) — partially exists via FRIDAY; surface on web Home.
9. **Bill photo flow** polish on web (camera → draft → confirm).
10. **Smart-home** (if you have devices) — start with one brand.
11. **Document brain** — upload PDF/notes → chunk → vectorize → ask.
12. **Android UI** — mirror the 3-AI selector and offline voice defaults.

### P3 — Nice to have
13. Wake-word tuning UI stats
14. Custom skill marketplace (your own L0 skills folder)
15. Family mode (second paired user with limited tools)

## Free-tier rules of thumb
- Prefer offline TTS + fast intents always
- Use reason model only when complexity score is high
- Cache short answers
- Cap reflection to one cheap pass
- Keep Vectorize under MAX_FACTS prune

## How to measure “smarter”
After deploy, for 1 week log:
- % of messages handled by quickIntent (no AI)
- Average steps per AI turn
- User corrections / “galat” feedback
- TTS mode usage offline vs server
