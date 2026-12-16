# Parcours distributeur

Décidé avec Louis le 17/11/2026, à partir du retour de Gonzague (BoucheCousue, infogérance) : les distributeurs ne proposent pas la location parce que c'est trop d'administratif, que les plateformes des leasers sont pénibles, et qu'ils n'ont aucune visibilité sur les dossiers.

## Le parcours

1. **Activation (équipe everlease).** Sur la fiche société du CRM, carte « Partenaire distributeur », bouton « Activer comme partenaire ». La société passe en `lifecycle_stage = 'partenaire'`, avec `partner_enabled = true`. Ce bouton est réservé au droit `decide_requests`.
2. **Dossier envoyé par le partenaire**, de deux façons (décision de Louis du 16/12/2026 : ne pas bousculer leurs habitudes des portails Locam, Grenke…) :
   - **demande rapide** (`/app/partenaire/demande`, `POST /api/partner/requests`) : société cliente cherchée au registre (nom ou SIREN), montant HT, durée, matériel, email du client ;
   - **devis** (« Nouveau financement ») : dépôt, lecture IA, lignes, durée ; à l'étape 4, le SIREN et l'email du client.
3. **Le dossier arrive chez notre équipe, rien ne part chez le client** (décision du 16/12/2026) :
   - il est rattaché à la société du client (SIREN, créée depuis le registre public si besoin) et au partenaire (`partner_company_id`, `partner_contact_id`) ;
   - il passe **en préparation**, comme un dossier assisté (`prepareForTeam`, `lib/dossier-store.ts`) : brouillon avec `assisted_at`, `invited_email` du client, situations et pièces demandées (le devis n'est pas redemandé s'il a été déposé). `user_id` est vidé : le partenaire suit le dossier depuis son espace, sans pouvoir donner l'accord ni déposer à la place de son client ;
   - l'analyse crédit tourne (elle accepte les brouillons en préparation) et prévient l'équipe ; l'affaire HubSpot est créée. Aucune offre n'est calculée à ce stade ;
   - le dossier apparaît dans « Dossiers à suivre » : « Dossier distributeur à vérifier ».
   - **L'équipe vérifie**, ajuste les pièces, puis clique « Envoyer l’invitation » sur la fiche : l'email nomme le distributeur et liste les pièces à déposer. Les relances automatiques suivent. Quand toutes les pièces sont validées et que le client a donné son accord, le dossier passe « transmis » et les offres se calculent (`completeIfReady`).
4. **Le client rejoint le dossier** (`/invitation/[token]`). Il crée son espace ou se connecte **avec l'email invité**, puis clique « Accéder à mon dossier » :
   - il devient propriétaire du dossier (`user_id`), et `client_joined_at` est daté ;
   - son compte est rattaché à la société du dossier, seulement si aucun autre compte n'y travaille (même règle que l'onboarding).
5. **Le client choisit son offre** dans le circuit habituel. Tant qu'il n'a pas rejoint le dossier, le partenaire ne peut pas confirmer à sa place (`confirmOffer` renvoie 403).
6. **Suivi par le partenaire** (`/app/partenaire`). Pour chaque dossier apporté par sa société : client, montant, loyer (indicatif ou choisi), durée, statut et **date de fin du contrat**. Statuts (`partnerStage`) : « En cours d’analyse », « En attente du client », « Offre à valider par le client », « Offre choisie, en vérification », « Transmis au financeur », « Accordé, en attente de démarrage », « Contrat actif », « Refusé ». Chaque ligne ouvre la fiche du dossier (`/app/partenaire/[id]`) : frise des étapes, matériel, loyer, état des pièces (jamais leur contenu). Ses devis en cours de saisie se reprennent depuis la liste. Le partenaire n'invite plus le client lui-même. Le financeur reste anonyme et la commission n'est pas affichée.
7. **Démarrage du contrat (équipe).** Sur la fiche dossier admin, « Démarrer le contrat » fait passer le dossier de `leaser_confirmed` à `active` avec `contract_start_date`. La date de fin vaut début + durée.

## Données (`20261118090000_partner_distributors.sql`)

- `companies.partner_enabled` : lisible par le compte pour sa seule société.
- `financing_requests` :
  - `partner_company_id` et `partner_contact_id`, **sans clé étrangère** : une seconde relation rendrait ambiguës les jointures `companies(...)` et `contacts(...)` existantes ;
  - `client_joined_at` ;
  - `contract_start_date`.
- Le navigateur ne peut écrire aucun de ces champs (politique restrictive `requests_insert_no_partner`).
- `request_invitations` (hash du jeton, email, expiration, acceptation, annulation) : serveur uniquement.

La migration suppose celles du CRM (`companies`, `contacts`) déjà appliquées.

## Hors périmètre pour l'instant

- Commission du partenaire.
- Intégration Sellsy, CRM ou ERP, et MCP.
- Plusieurs interlocuteurs côté client.
- Relance automatique d'un client qui n'a pas ouvert son lien.
