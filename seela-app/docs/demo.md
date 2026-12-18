# Environnement de démo (demo.everlease.fr)

Sert à présenter l'app à un prospect (client ou distributeur) et à tester un parcours de bout en bout sans toucher à la prod.

- **Code** : celui de la prod (branche `main`), dans un projet Vercel à part.
- **Base** : le Supabase du **staging**. Il reçoit toujours les migrations avant la prod, donc le code de `main` y tourne.
- **Mode démo** (`DEMO_MODE=1`, `lib/demo.ts`) :
  - un bandeau « Démonstration » en tête de chaque page ;
  - le site n'est pas indexé ;
  - les tâches planifiées ne tournent pas ;
  - **tous les emails partent vers une seule boîte** (`DEMO_EMAIL`), y compris ceux destinés à l'équipe. Le sujet indique le destinataire réel : `[Démo · client@…] Vos offres`.
- **Intégrations coupées** en ne posant pas leurs clés : HubSpot, Slack, Lemlist, FullEnrich, Pappers, boîte mail.
- **La vraie IA reste active** : elle lit les devis et rédige l'analyse crédit, pour quelques centimes par devis.

## Mise en place (une fois, par Louis)

1. **Boîte démo** : créer `demo@everlease.fr` chez Hostinger.
2. **Projet Vercel** « everlease-demo » :
   - même dépôt, dossier racine `seela-app`, branche de production `main` ;
   - domaine `demo.everlease.fr` ;
   - Deployment Protection désactivée **sur ce projet seulement**, pour que Sumer et Lorenzo y accèdent sans compte Vercel.
3. **Variables d'environnement** du projet (Production) :

   | Variable | Valeur |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | celles du **staging** (jamais la prod) |
   | `NEXT_PUBLIC_SITE_URL`, `APP_URL` | `https://demo.everlease.fr` |
   | `DEMO_MODE` | `1` |
   | `DEMO_EMAIL` | `demo@everlease.fr` |
   | `RESEND_API_KEY` | la clé Resend, pour que la boîte démo reçoive vraiment les emails |
   | `ANTHROPIC_API_KEY` | la clé Anthropic |

   **À ne pas poser** : `HUBSPOT_ACCESS_TOKEN`, `HUBSPOT_PORTAL_ID`, `SLACK_WEBHOOK_URL`, `LEMLIST_API_KEY`, `FULLENRICH_API_KEY`, `PAPPERS_API_KEY`, `CRON_SECRET`, `NEXT_PUBLIC_POSTHOG_KEY`, `CRM_EXPORT_TOKEN`, `EVERLEASE_MCP_TOKEN`, `EVERLEASE_MCP_ADMIN_USER_ID`, `EMAIL_ENCRYPTION_KEY`, ni aucune variable IMAP.
4. **Supabase staging** : dans Authentication › URL Configuration, ajouter `https://demo.everlease.fr/**` aux Redirect URLs. Sans cela, la connexion Google et les liens email renvoient vers le staging.
5. **Mot de passe des comptes démo** : ajouter `DEMO_PASSWORD=…` (12 caractères ou plus) dans `seela-app/.env.staging.local`. Il se transmet par le gestionnaire de mots de passe, jamais par chat.
6. **Créer les trois jeux de comptes** (voir ci-dessous).

## Comptes et remise à zéro

Il y a un jeu par personne (`louis`, `sumer`, `lorenzo`), pour que deux démos ne se mélangent pas. Pour créer un jeu ou le remettre à zéro avant un rendez-vous :

```bash
npm run demo:seed -- sumer
```

La commande efface les dossiers et pièces du jeu, recrée les données, et remet le mot de passe `DEMO_PASSWORD`. Elle refuse de tourner ailleurs que sur le staging.

| Compte | Email | Ce qu'il montre |
|---|---|---|
| Distributeur | `<prénom>.distributeur@demo.everlease.fr` | Horeca Équipement Démo, partenaire. Il a deux clients : la boulangerie, avec des offres, et un restaurant invité qui n'a pas encore rejoint le dossier |
| Client | `<prénom>.client@demo.everlease.fr` | Boulangerie Démo du Port : un dossier avec deux offres, un dossier apporté par le distributeur, un contrat actif, un brouillon |
| Client à inviter | `<prénom>.brasserie@demo.everlease.fr` | Brasserie Démo des Halles, sans dossier, pour montrer une invitation en direct |
| Équipe | `<prénom>.equipe@demo.everlease.fr` | Le back-office : rôle `admin` pour Louis, `commercial` pour Sumer et Lorenzo (ils ne voient pas les financeurs) |

Les sociétés sont fictives. Leurs SIREN commencent par 990, une plage qui n'est attribuée à aucune vraie société.

## Script de démo : le parcours distributeur (10 minutes)

1. **Connexion en distributeur.** « Mes clients » : chaque dossier apporté, son statut (« En cours d’analyse », « En attente du client », « Offre à valider par le client »…), ses pièces, la fin du contrat. Cliquer sur une ligne ouvre la fiche du dossier : la frise des étapes, le matériel, le loyer, l'état des pièces.
2. **Deux façons d'envoyer un dossier**, comme sur les portails des loueurs :
   - **« Demande rapide »** : la société cliente (nom ou SIREN, recherche au registre), le montant HT, la durée, le matériel et l'email du client ;
   - **« Déposer un devis »** : l'IA lit les lignes du PDF, on coche et on choisit la durée.

   Dans les deux cas, indiquer comme client la Brasserie Démo des Halles : SIREN affiché par `npm run demo:seed` (par exemple `990130000` pour Louis), email `<prénom>.brasserie@demo.everlease.fr`. **Remplacer le SIREN pré-rempli** depuis le devis, sinon le dossier se rattache à la vraie société du devis.
3. **Envoyer à everlease.** Rien ne part chez le client : le dossier apparaît « En cours d’analyse ». C'est le message clé pour le distributeur : son client n'est contacté qu'une fois le dossier vérifié.
4. **Côté équipe** (compte `<prénom>.equipe@…`, aller sur `/admin/a-suivre`) : « Dossier distributeur à vérifier ». Sur la fiche : l'analyse crédit, les pièces demandées (on peut en ajouter, en retirer, en déposer), puis **« Envoyer l’invitation »**. L'email arrive dans la boîte démo (`[Démo · <prénom>.brasserie@…]`), en nommant le distributeur. Côté distributeur, le statut passe à « En attente du client ».
5. **Côté client.** Ouvrir le lien dans une fenêtre de navigation privée, se connecter en brasserie : le dossier l'attend, avec les pièces à déposer. Les financeurs n'apparaissent que par leur type (« Financeur A · Banque »).

**À ne pas dire en démo** : aucun délai de financement promis (le seul engagement est un rappel sous 24 h ouvrées), aucun nom ni nombre de financeurs, aucune garantie d'acceptation. Les loyers sont indicatifs, hors assurance et services.

## Limites

- Les comptes de test des parcours automatiques (`e2e-…@everlease.test`) passent parfois dans l'admin de démo. Ils sont effacés au bout de quelques heures.
- Un dossier créé en démo pour une **vraie** société (SIREN réel) reste dans le staging : la remise à zéro n'efface que les sociétés du jeu.
- Le staging n'a qu'un financeur actif. Les offres d'un dossier créé en direct viennent de son barème, et le client n'en voit que le type.
