---
name: feedback-autonomous-testing
description: "Louis chose the develop-branch circuit on 2026-11-04 - Claude merges green PRs into develop and tests itself; Louis tests once a day and alone approves develop to main"
---

Don't block on Louis's manual tests after each PR. Branch from `develop`, PR to `develop`, merge it myself when CI is green; test with `npm run test:staging` (real logged-in flows, screenshots in `test-results/screens/`). Once a day: one PR `develop` → `main`, with a short list of what only he can judge.

**Why:** stated 2026-11-04 after several rounds of "test this with your account" slowed everything down; he picked "Branche develop" over grouped PRs.
**How to apply:** the agreement covers merges into `develop` only. Merging into `main` still needs his explicit approval of that PR. A PR with a SQL migration waits until he has applied it on staging. Tests on staging only, never prod. Full rules in `seela-app/AGENT.md` §2 and §6. Related: [autonomous-dev-agent](autonomous-dev-agent.md), [vercel-project-louis](vercel-project-louis.md).

**17/11/2026 — Lorenzo autonome** : Louis veut que Lorenzo code et mette en prod sans l'attendre, en étant seulement prévenu. Une mise en prod peut donc être validée par Lorenzo pour celle qu'il porte ; le workflow `notify-prod.yml` ouvre une issue assignée à Louis à chaque arrivée sur `main` (PR #92). Mes propres sessions (avec Louis) gardent la règle : jamais `main` sans l'accord explicite de Louis. Aucun agent n'agit sur la base de prod ; un accès Supabase MCP ne doit couvrir que le staging (l'org « Louis Org » contient sans doute aussi la prod).
