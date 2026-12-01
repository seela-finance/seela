---
name: vercel-project-louis
description: "Since 2026-11-03 everlease prod runs on Louis's own Vercel team (not Aurélien's); env layout Production=prod Supabase, Preview=staging"
---

On 2026-11-03 the app was re-created on Louis's Vercel account (transfer from Aurélien's `aaudelins-projects` was paid/painful). Team "Everlease" `team_GSVWcqMW3qXg0g7ehfuCW4K7`, project `seela` `prj_wer1k3OQv5h8eZeneYjXmmf4QLDp`, repo seela-finance/seela, domains everlease.fr (308 → www) + www.everlease.fr. DNS at Hostinger (Louis has access).

Env layout: Production vars come from the Supabase Vercel integration (prod `pniqvqseijmohuuljppm`) + manual ANTHROPIC/RESEND/PAPPERS/EMAIL_MODE=production/SEELA_ADMIN_TOKEN. Preview has 3 manual vars pointing to staging `fmbvvzmoepsyjlhrmbpy` (integration can't link a 2nd Supabase project). No EMAIL_MODE/RESEND in Preview on purpose. Checked 2026-11-05: Preview also has no ANTHROPIC_API_KEY or PAPPERS_API_KEY, and `develop` has no branch-specific vars, so document analysis fails on the develop URL until Louis adds the key (flagged to him, his call). 17/11/2026 : Louis ne prend pas de place Vercel pour Lorenzo (plan payant requis) ; Lorenzo n'ouvre pas les previews et teste en local. Si un déploiement d'un commit de Lorenzo affiche « Authorization required », c'est Louis qui l'approuve dans Vercel.

**Why:** Louis edited the integration vars' target once and moved prod vars to Preview by mistake — always tell him to "Add New" rather than edit, and verify targets + decoded anon `ref` after any env change.
**How to apply:** Vercel MCP can read/verify; editing env vars via MCP is blocked by auto mode (Louis edits himself). Redeploying prod requires his explicit OK. Pending: Node 26.x → 24.x, Aurélien to disconnect old project. Resend: domain everlease.fr lives on Louis's Resend account (broutin.louis), re-verified 2026-11-03 after DKIM `resend._domainkey` was missing — a 403 "domain is not verified" in logs means check that first. Related: [brand-rebrand-everlease](brand-rebrand-everlease.md), [autonomous-dev-agent](autonomous-dev-agent.md).
