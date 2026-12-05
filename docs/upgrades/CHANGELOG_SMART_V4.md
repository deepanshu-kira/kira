# KIRA Smart v4 — Deep Intelligence Upgrade

Goal: free-tier ke andar professional-grade reasoning, memory aur multi-step capability.

## Core brain upgrades (`src/brain/agent.ts`)

1. **Complexity-aware reasoning**
   - `complexityScore()` estimates how hard the request is (length, compare/plan/why, multi-question).
   - Step budget scales: simple 5 → medium 6 → hard 8 (`MAX_STEPS` raised from 5 → 8).

2. **Self-reflection pass**
   - Non-trivial answers get a cheap second pass (`reflectAnswer`) on the **fast** tier.
   - Fixes unclear numbers, missed parts of the question, language consistency — without another heavy tool loop.

3. **History compression**
   - For complex chats, older turns are summarised (`compressHistory`) so effective context is longer while staying free-tier friendly.
   - Recent 4–6 turns stay raw; older ones become a short bullet summary injected into the system prompt.

4. **Stronger system prompt**
   - Explicit reasoning rules: plan → tools → synthesise → self-check.
   - Optional `plan` field in model JSON so multi-step work stays coherent.
   - More facts retrieved (up to 10) when the question is complex.

5. **Smarter tier selection**
   - Short/simple first step → `fast`.
   - Complex or later steps → `reason`.
   - Reflection always uses `fast` (cost control).

## Memory upgrades (`src/memory/memory.ts`)

- New **`searchFactsHybrid`**: FTS + vector results re-ranked by token overlap + position prior.
- Complex questions get more facts (6 → 10).
- Existing Vectorize + FTS path kept; hybrid is additive and safe.

## Provider (`src/ai/provider.ts`)

- Tiny **per-isolate reply cache** for identical short prompts (90s TTL, max ~40 entries).
- Saves free-tier tokens on repeated short asks (time, simple facts, etc.).

## Planning skill (`src/skills/planning.ts`)

- New **`skill_step_plan`**: deterministic multi-step checklist helper (no AI call).
- Still includes decision matrix + focus plan.

## Router (`src/brain/router.ts`)

- Research / compare / analyse patterns boosted toward **scout** agent.

## Dashboard (from previous upgrade)

- Multi-AI Home: Friday / Jarvis / Edith cards with live orbs.
- Offline-first browser voice (fast).
- Cooler glass / holographic UI.

## How to apply

1. Backup your current project.
2. Copy files from this zip over your tree:

```bash
# Brain
cp src/brain/agent.ts      /path/to/kira-main/src/brain/
cp src/brain/router.ts     /path/to/kira-main/src/brain/

# Memory
cp src/memory/memory.ts    /path/to/kira-main/src/memory/

# Provider
cp src/ai/provider.ts      /path/to/kira-main/src/ai/

# Planning skill
cp src/skills/planning.ts  /path/to/kira-main/src/skills/
```

3. **One-line wire-up** in `src/skills/index.ts`  
   Make sure `planningTools` still exports the new tool (it is already in the array if you replace the whole file).  
   If you keep your old index, ensure:

```ts
import { planningTools } from './planning.ts';
// ...
...planningTools,
```

4. Dashboard (optional but recommended):

```bash
cp -r public/dashboard/* /path/to/kira-main/public/dashboard/
```

5. Deploy:

```bash
npm test
npx wrangler deploy
```

## What this does *not* claim

- No paid models required.
- No new external paid APIs.
- Eval harness (automated test suite of 50+ hard cases) is the next recommended step after you run this for a few days and collect real misses.

## Expected feel after deploy

- Complex “compare / plan / research” questions go deeper (more steps + reflection).
- Memory answers feel more relevant.
- Repeated short questions respond faster (cache).
- Dashboard looks and behaves like a multi-AI team.
