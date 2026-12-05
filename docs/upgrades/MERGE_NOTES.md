# Merge notes (v3.4.0 + Smart v4 + Dashboard v4.2)
Base: kira-v3_4_0-smart. Layers applied in order: multi-ai-dashboard -> smart-v4-full-upgrade(-1) -> dashboard-animations -> smart-v4_2-complete.
- Dashboard: v4.2 files (multi-AI, animations, voice engine, command palette) replace public/dashboard/*.
- memory.ts (searchFactsHybrid), router.ts (scout boost), parse.ts (plan field), planning.ts (skill_step_plan): taken from v4.2.
- brain/agent.ts: NOT overwritten. v4.2's file renamed handleText -> runAgent and dropped lock/readOnly/team/forceAgent handling, so it would have broken telegram, routes, autorun, team tool and tests. v4 features (complexity score, 5-8 steps, hybrid memory, history compression, reflection, plan field) were ported into the existing handleText instead.
- ai/provider.ts: v4.2's cache patch was pasted inside the generate() signature (did not compile). Rewritten as an opt-in cache (cache: true).
- Dropped: public/dashboard/package.json (stray copy of root package.json).
- v4.3 (3.5.0): see docs/upgrades/CHANGELOG_V4_3.md
