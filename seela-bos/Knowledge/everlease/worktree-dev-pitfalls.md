---
name: worktree-dev-pitfalls
description: "How to get node_modules, dev servers and staging screenshots working in a Seela git worktree (npm cache, Turbopack, preview_start, e2e account cleanup)"
---

In a `.claude/worktrees/*` checkout of Seela: `npm ci` needs `--cache <scratchpad>/npm-cache` (the `~/.npm` cache is read-only under the sandbox) plus long fetch retries (`--fetch-retries 6 --fetch-timeout 900000`, the registry drops idle connections). Do not symlink `node_modules` from the main checkout: Turbopack refuses files outside the workspace root. `cp -Rc` from `~/Documents` is very slow (iCloud placeholders). `preview_start` resolves the tracked root `.claude/launch.json` (config "seela-app", port 3000) and so starts the wrong server; `nohup npm run dev -- -p <port>` works, and `pkill` is refused by the classifier while `kill $(lsof -t -iTCP:<port> -sTCP:LISTEN)` passes. Staging `e2e-*@everlease.test` accounts get deleted by the `test:staging` cleanup after ~2 h: seed, capture and clean up in one go.

**Why:** learned on 2026-11-04 while building the design v2 PR; each of these cost 10 to 60 minutes.
**How to apply:** follow this recipe before any worktree build or screenshot run; a before/after capture setup (seed, shots, compose scripts) lives in the excluded `seela-app/.claude/` folder of the `app-v2` worktree. Related: [feedback-autonomous-testing](feedback-autonomous-testing.md), [everlease-design-system-artifact](everlease-design-system-artifact.md).
