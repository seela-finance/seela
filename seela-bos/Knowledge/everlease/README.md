# Connaissances partagées everlease

Fiches lues par toutes les sessions Claude de l'équipe (Louis, Sumer, Lorenzo). Une fiche = un sujet, datée à l'intérieur.

Règles :
- Rien de personnel ici (cadre individuel, rémunération, situation perso) : ça reste dans la mémoire privée de chacun.
- Pas de données de prospects ou de clients (noms, emails, téléphones, comptes) : elles vont dans le CRM ou le Drive partagé.
- Quand une décision change, mettre la fiche à jour plutôt que d'en créer une nouvelle.

## Stratégie et offre

- [projet-rollup-leasing](projet-rollup-leasing.md) : Projet de référence de Louis depuis le 16/11/2026 : everlease, courtier/plateforme de financement locatif démarré en organique, puis roll-up de loueurs indépendants ; thèse, séquence, cibles, points ouverts
- [everlease-positionnement-offre](everlease-positionnement-offre.md) : Les trois positionnements organiques légitimes d'everlease (apport direct, financement des ventes de distributeurs, captives sur mesure), l'offre et les economics (commission leaser ~2 % + frais client équivalents), les sales materials à construire
- [panel-leasers](panel-leasers.md) : Panel de leasers d'everlease au 16/11/2026 : Grenke (convention en cours, barème reçu), GreenLeaze (contrat d'apport 6 %), contacts BNP Lease et Leasecom pas encore activés
- [grenke-partnership](grenke-partnership.md) : Grenke (contact Florent Loisel) = 1er leaser qualifié le 09/11/2026 ; conditions, commission 2 %, barème renvoyé mi-novembre à analyser et intégrer
- [greenleaze-stephane-richard](greenleaze-stephane-richard.md) : Stéphane Richard (GreenLeaze) : leaser indépendant B2C en construction (« Alma de la location »), contrat d'apport 6 % signé avec Louis, rien apporté encore ; à brancher sur everlease et à utiliser pour du custom et du volume
- [segment-cafe-machines](segment-cafe-machines.md) : Torréfacteurs, vendeurs de machines à café et distribution automatique = segment partenaire fort pour everlease (précédent Finaho/Brâam), à ne pas déprioriser
- [terrain-distributeurs-sumer](terrain-distributeurs-sumer.md) : Terrain de Sumer (novembre 2026) : 12 calls distributeurs CHR et fabricants médical, learnings (faible pénétration et refus en CHR, médical verrouillé par les banques, récupérabilité), benchmark concurrents (Leasy, Viatelease, Infibail) et où tout cela vit dans Notion

## Ventes et prospection

- [sales-materials-everlease](sales-materials-everlease.md) : Où vivent les sales materials everlease (one-pager distributeur publié le 16/11/2026, grille tarifaire xlsx) et ce qui reste à produire (one-pager client, deck, page distributeurs, FAQ, convention)
- [outbound-gtm-stack](outbound-gtm-stack.md) : Chosen outbound/cold-email stack and ICP for everlease (Lemlist + Mailpool, independent French hoteliers)
- [campagne-d01-chr-sourcing](campagne-d01-chr-sourcing.md) : Campagne Lemlist D01 Distributeurs CHR — sourcing et import du 23/11/2026 (143 leads), copy de Louis injecté le 24/11/2026 avec A/B région sur l'email 1, campagne non lancée
- [politique-email-surbl](politique-email-surbl.md) : Page publique /politique-email (30/11/2026) publiée pour le délistage SURBL des domaines d'envoi ; ses engagements contraignent toute campagne de prospection
- [parcours-distributeur](parcours-distributeur.md) : Parcours distributeur everlease (PR #117 mergée dans develop le 17/11/2026) : le partenaire monte le dossier de son client, le client confirme par lien, suivi « Mes clients » ; ordre de mise en prod imposé (CRM puis migration partenaire puis code)

## Marque, site et mesure

- [brand-rebrand-everlease](brand-rebrand-everlease.md) : Seela is being rebranded to \"everlease\" — domain, brand mark, and where the icon asset lives
- [everlease-design-system-v2](everlease-design-system-v2.md) : Toute UI everlease suit le design system v2 dans sa version « Aurore » (24/11/2026) : scènes en dégradé, cartes produit flottantes, photos noir et blanc, financeurs par type ; où sont les règles et le code de référence
- [everlease-design-system-artifact](everlease-design-system-artifact.md) : Where the everlease Design System artifact lives (claude.ai, organisation Team everlease depuis le 01/12/2026), built 2026-11-04 from the zip (v1) then rewritten to v2
- [everlease-home-exploration-aurore](everlease-home-exploration-aurore.md) : Exploration design de la home everlease du 24/11/2026 (canvas Design à part) : ambiance « Aurore » validée par Louis, ce qu'il a tranché sur le contenu, et sa règle sur les faux témoignages et faux logos
- [everlease-seo-marketing-pages](everlease-seo-marketing-pages.md) : Where the everlease.fr SEO/GEO marketing pages live and how they're built; the planned next steps (secteurs, blog)
- [everlease-mesure-acquisition](everlease-mesure-acquisition.md) : Mesure d'everlease en prod depuis le 18/11/2026 : attribution des leads (cookie ev_src → companies.attribution), PostHog UE sans cookie (projet 356594, /ingest), onglets admin Acquisition et Partenaires ; pas de Google Analytics

## Tech et façon de travailler

- [autonomous-dev-agent](autonomous-dev-agent.md) : Projet d'agent IA qui développe everlease en continu depuis des GitHub Issues ; état d'avancement et prochaines étapes
- [feedback-autonomous-testing](feedback-autonomous-testing.md) : Louis chose the develop-branch circuit on 2026-11-04 - Claude merges green PRs into develop and tests itself; Louis tests once a day and alone approves develop to main
- [agent-analyste-credit](agent-analyste-credit.md) : Agent analyste crédit everlease (17/11/2026) — où il vit, comment il se déclenche, en prod depuis le 17/11/2026 via hotfix #111 (lecture profiles) ; la version CRM reste sur develop
- [vercel-project-louis](vercel-project-louis.md) : Since 2026-11-03 everlease prod runs on Louis's own Vercel team (not Aurélien's); env layout Production=prod Supabase, Preview=staging
- [supabase-sql-editor-quirks](supabase-sql-editor-quirks.md) : Comment faire passer du SQL à Louis dans le SQL editor Supabase prod sans erreurs fantômes (presse-papiers, pas de commentaires, wrapper pg_temp)
- [worktree-dev-pitfalls](worktree-dev-pitfalls.md) : How to get node_modules, dev servers and staging screenshots working in a Seela git worktree (npm cache, Turbopack, preview_start, e2e account cleanup)
- [feedback-chercher-avant-de-demander-client](feedback-chercher-avant-de-demander-client.md) : Qualifier soi-même le matériel d'un devis (recherche web de chaque référence) avant de poser une question au client
