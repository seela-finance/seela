---
name: agent-analyste-credit
description: "Agent analyste crédit everlease (17/11/2026) — où il vit, comment il se déclenche, en prod depuis le 17/11/2026 via hotfix #111 (lecture profiles) ; la version CRM reste sur develop"
---

Louis a demandé le 17/11/2026 un agent qui analyse chaque demande entrante comme un analyste crédit et fait un récap des demandes reçues. Construit dans `seela-app/` (PR #107, mergée dans `develop` le 17/11/2026) :

- `lib/credit-analysis.ts` (pur : indicateurs, alertes, prompt, lecture JSON, emails) et `lib/credit-analyst.ts` (serveur : lecture Supabase, registre data.gouv client + fournisseur, `diagnoseMatching`, appel Claude `claude-opus-5-5` effort medium, table `credit_analyses`, email équipe + Slack).
- Déclencheurs : `after()` dans la route de soumission ; bouton « Relancer l'analyse » sur `/admin/dossiers/[id]` (droit `decide_requests`, journalisé) ; cron Vercel `GET /api/cron/credit-recap` (vercel.json, 6h UTC jours ouvrés, auth `CRON_SECRET`, fenêtre 1 j / 3 j le lundi, 3 analyses manquantes par passage).
- Doc : `seela-app/docs/analyste-credit.md`.

**Why:** choix d'un agent intégré à l'app (par dossier, mémo stocké, visible dans le back-office) plutôt qu'une routine Claude Code : déclenchement immédiat à la soumission, pas de credentials prod à donner à un agent externe, conforme à AGENT.md.

**How to apply:** avant de considérer l'agent en service : appliquer la migration `20261117180000_credit_analyses.sql` (staging puis prod), définir `CRON_SECRET` dans Vercel, vérifier que `LEADS_EMAIL` contient les bons destinataires. Le test de parcours staging (`npm run test:staging`) vérifie l'affichage de l'analyse via le faux modèle (`e2e/support/fake-anthropic.mjs` répond un mémo quand le prompt système contient « analyste crédit »). Voir [autonomous-dev-agent](autonomous-dev-agent.md) et [feedback-autonomous-testing](feedback-autonomous-testing.md).

**Mise en prod (17/11/2026 soir) :** PR #107 mergée dans `develop` ; `CRON_SECRET` créé dans Vercel Production (projet `seela`, équipe `everlease`, valeur générée par Claude, non notée ailleurs). Louis veut l'analyste en prod **seul**, sans le CRM de Lorenzo (#96, #97, #100), que Lorenzo portera lui-même avec ses 4 migrations. Comme l'analyste de `develop` lit `companies`/`contacts` (absents de `main`), la mise en prod passe par un hotfix depuis `main` : branche `hotfix/analyste-credit`, PR #111 vers `main`, où `lib/credit-analyst.ts` lit `profiles` (helpers `companyOf`/`contactOf`) ; `develop` garde la version CRM, à conserver au prochain merge `develop` → `main`. PR release globale #110 fermée. PR de synchro `main` → `develop` #109 ouverte (hotfixes portés en double ; sa CI échouait sur le parcours CRM de Lorenzo, relancée). **En prod depuis le 17/11/2026 (soir)** : migration `credit_analyses` passée par Louis, PR #111 mergée dans `main` (commit 2b53419) ; variables CRM (`LEMLIST_API_KEY`, `EMAIL_ENCRYPTION_KEY`) à la charge de Lorenzo.

**Emails contact@everlease.fr :** Louis confie la remontée des demandes reçues par email à Lorenzo (17/11/2026), qui l'intègre dans son chantier CRM/IMAP. Ne pas relancer ce sujet ; la carte de session a été retirée.
