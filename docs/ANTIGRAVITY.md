# Using Antigravity IDE with KIRA

Antigravity now comes in parts: the **Antigravity app** (command center, runs agents), the **Antigravity IDE** (editor + terminal + agent panel; if you only see the app, click **Install IDE** at the top right) and a CLI (`agy`). For KIRA use the **IDE**. Source: Google's getting-started codelabs. Menus can change between versions.

## One-time setup
1. Install Antigravity (antigravity.google), sign in with Google, accept the data policy, pick a theme.
2. Install the IDE if asked. Install only the extensions you need.
3. When it asks how the agent should work, choose **Review-driven development**. In Settings (bottom right) keep the **terminal policy on "ask/review"**, not "Auto", so the agent cannot run commands without you. KIRA's AGENTS.md also forbids deploy and secret commands.

## Open KIRA
1. Open the IDE -> open the `kira` folder (File -> Open Folder, or "Add Folder" in the app).
2. Terminal -> New Terminal. This terminal is a normal terminal (not AI). Run `npm install`, `npm test`.
3. Make sure `AGENTS.md` is in the root: the agent reads it as project rules.

## Give the agent a job
1. Open the agent panel (or New Task in the app) and select the `kira` folder.
2. Choose **Plan** mode for real work (it writes an implementation plan first). **Fast** mode is for tiny fixes only.
3. Type: *"Read docs/MASTER_PROMPT.md and AGENTS.md. Do Phase 5. Show me the plan first."*
4. Read the **implementation plan**. Add comments to fix it. Approve only when it is right.
5. When it finishes read the **walkthrough**, and **Review changes** to see every edited line.
6. You run `npm test` yourself. You run `wrangler deploy` and every `wrangler secret put` yourself. Then `git commit` and `git push`.

## Do not
- Do not let the agent open `.dev.vars` or print keys.
- Do not approve a plan that adds Stockky trading routes, banking, UPI or sends REAL data to AI.
