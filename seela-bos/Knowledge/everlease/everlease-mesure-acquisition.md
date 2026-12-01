---
name: everlease-mesure-acquisition
description: "Mesure d'everlease en prod depuis le 18/11/2026 : attribution des leads (cookie ev_src → companies.attribution), PostHog UE sans cookie (projet 356594, /ingest), onglets admin Acquisition et Partenaires ; pas de Google Analytics"
---

Décidé avec Louis le 18/11/2026 (il n'y avait aucun outil de mesure) :
- **Attribution des leads** (#129, doc `seela-app/docs/attribution-leads.md`) : `proxy.ts` retient la première source (utm_*, référent, direct) dans le cookie `ev_src` (90 j, httpOnly), copiée sur `companies.attribution` / `attribution_channel` à l'inscription, l'onboarding et au formulaire expert. Migration `20261118140000_lead_attribution.sql` appliquée staging et prod. Les leads antérieurs sont « Non renseigné ».
- **PostHog** (#132, projet EU 356594, clé `NEXT_PUBLIC_POSTHOG_KEY` en « Config » dans Vercel) : `persistence: 'memory'` (aucun cookie ni stockage, pas de bandeau), envois via `/ingest` réécrit vers eu.i.posthog.com, jamais sur /admin, identify par id interne (pas l'email). Événements : inscription, devis_depose, dossier_transmis, offre_choisie, demande_expert. Vérifié en prod le 18/11 (POST /ingest/e/ 200, aucun stockage).
- **Admin** : `/admin/acquisition` (leads → dossiers → acceptés → financé par canal et campagne) et `/admin/partenaires`.

**Why:** Louis veut savoir quel canal rapporte des contrats ; GA4 écarté (bandeau CNIL, pas de lien au contrat).
**How to apply:** ne pas réintroduire GA ni de cookie de mesure sans en parler ; une nouvelle étape d'entonnoir = `track()` de `lib/track.ts`. Points ouverts : mention du cookie `ev_src` dans la politique de confidentialité (statut CNIL à valider), lien « Voir le parcours dans PostHog » sur la fiche contact (proposé, pas fait). Voir [parcours-distributeur](parcours-distributeur.md), [outbound-gtm-stack](outbound-gtm-stack.md).
