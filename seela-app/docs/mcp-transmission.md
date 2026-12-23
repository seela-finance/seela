# Serveur MCP « Transmission »

Piloter depuis Claude ce que l'équipe fait depuis la fiche dossier, section Financeurs : ajouter un financeur,
joindre la note de crédit, créer le lien de partage et le message, noter l'envoi puis la réponse.
Mêmes règles que les boutons de l'admin (le code est partagé : `lib/transmission-ops.ts`), même journal
(`admin_events`), même synchro HubSpot. **Aucun email ne part** : Claude prépare le message (par exemple en brouillon
Gmail), la personne l'envoie, puis Claude appelle `marquer_envoye`.

Depuis le 21/12/2026, il pilote aussi les **pièces d'un dossier** (`lib/pieces-ops.ts`, partagé avec l'admin) : les
voir, en demander une au client, déposer à sa place un fichier reçu par email. `demander_piece` écrit au client
(email de la plateforme, voir plus bas).

Depuis le 23/12/2026, il **crée aussi les dossiers** et **invite le client** (`lib/dossier-ops.ts`, partagé avec le
formulaire « Nouveau dossier »).

## Adresse et accès

`https://www.everlease.fr/api/mcp` (transport HTTP MCP, réponses JSON, sans session). Deux façons d'y accéder, toujours
au nom d'un membre de l'équipe qui a le droit « décider des dossiers » (rôle admin) : ses actions sont faites et
journalisées à son nom.

### Connecteur Claude (Claude Desktop, claude.ai, mobile) : connexion OAuth

Chacun, dans Claude : Réglages › Connecteurs › Ajouter un connecteur personnalisé, nom « everlease », adresse
`https://www.everlease.fr/api/mcp`, sans identifiant ni secret. Claude ouvre everlease : on se connecte comme pour
l'admin (Google ou lien par email), puis on clique « Autoriser » sur `/admin/connecteur-claude`.

- Rien à distribuer. L'accès s'arrête si la personne quitte l'équipe ou perd le droit de décider (vérifié à chaque appel).
- Jeton d'accès d'une heure, renouvelé par Claude pendant 30 jours ; au-delà, reconnecter.
- OAuth 2.1 sans table (`lib/mcp/oauth.ts`) : enregistrement dynamique des clients, codes et jetons signés par HMAC.
  Seules les adresses de retour de Claude (`claude.ai`, `claude.com`) et `localhost` sont acceptées.
- Secret : `MCP_OAUTH_SECRET` s'il est posé, sinon dérivé de `SUPABASE_SERVICE_ROLE_KEY`. Le changer coupe toutes les
  connexions (chacun reconnecte) : c'est le moyen de tout révoquer d'un coup.
- Points d'entrée : `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`,
  `/api/oauth/register`, `/api/oauth/authorize`, `/api/oauth/token`.

### Jeton personnel (Claude Code, scripts)

- `Authorization: Bearer <jeton>`. Vercel ne garde que l'empreinte : `EVERLEASE_MCP_KEYS` = entrées
  `<user_id>:<sha256 hex du jeton>` séparées par des virgules. Jeton inconnu : 401.
- Couper l'accès d'une personne : retirer son entrée et redéployer.
- Le jeton se transmet par le gestionnaire de mots de passe, jamais dans une conversation, un email ou un ticket.
- Claude Code sait aussi se connecter en OAuth : `claude mcp add --transport http everlease https://www.everlease.fr/api/mcp`,
  puis `/mcp` › everlease › s'authentifier. Le jeton personnel reste utile pour les usages sans navigateur.

Mise en place d'un jeton :

1. `node scripts/mcp-key.mjs <user_id>` (le `user_id` de la table `admins`) : affiche le jeton et l'entrée à ajouter.
2. Vercel : ajouter l'entrée à `EVERLEASE_MCP_KEYS` (Production), puis redéployer.
3. La personne range le jeton dans son shell (`export EVERLEASE_MCP_TOKEN=…` dans `~/.zshrc`) et lance
   `claude mcp add --transport http --scope user everlease https://www.everlease.fr/api/mcp --header "Authorization: Bearer $EVERLEASE_MCP_TOKEN"`.

## Outils

| Outil | Écrit | Ce qu'il fait |
|---|---|---|
| `dossiers` | non | Dossiers en cours (préparés ou soumis) et, par financeur : envoyé ou non, lien, ouvertures, note, réponse. Filtre par société ou référence. |
| `financeurs` | non | Financeurs actifs et leur référent. |
| `ajouter_financeur` | oui | Ajoute un financeur au dossier. |
| `copier_note` | oui | Reprend pour un financeur la note de crédit jointe pour un autre (fichier copié). |
| `preparer_depot_note` | oui | Adresse de dépôt signée pour un PDF local + commande `curl` à lancer. |
| `joindre_note` | oui | Rattache le PDF déposé à l'envoi : il apparaît sur le lien. |
| `creer_lien` | oui | Lien actif (ou nouveau avec `nouveau: true`) + objet et message proposés. |
| `marquer_envoye` | oui | Équivaut à « J'ai envoyé le lien ». Seulement après l'envoi réel. |
| `noter_reponse` | oui | Accord, pièce demandée ou refus (motif obligatoire, ferme le lien). |
| `creer_dossier` | oui | Dossier préparé par l'équipe, à partir du devis ou à la main. Sans `confirmer` : récapitulatif, rien n'est créé. Avec `confirmer: true` : dossier créé, devis joint, affaire HubSpot créée ou rattachée. Aucun email. |
| `inviter_client` | oui | Email « Votre dossier est prêt ». Sans `confirmer` : destinataire et pièces listées, rien ne part. Déjà invité : renvoi avec un nouveau lien. |
| `pieces` | non | Pièces du dossier et leur état ; dit si le client est déjà invité. |
| `demander_piece` | oui | Demande une pièce (nommée en clair : « liasse », « Kbis », « relevés »…, ou `autre` + libellé) sur un dossier préparé par l'équipe, en préparation. Client invité : email « une pièce de plus » tout de suite. Pièce déjà attendue (la dernière liasse) : pas de doublon, l'email sert de relance. |
| `deposer_piece` | oui | Dépose un fichier reçu par email, validé d'office. Deux appels : adresse de dépôt + `curl`, puis rattachement avec `chemin`. Pièce du profil (liasse, Kbis…) : rangée dans le profil de la société (liasse : `annee`, par défaut l'exercice attendu). Pièce du dossier (devis…) : doit avoir été demandée. |

Les dossiers se désignent par leur référence `C-XXXX-XXXX` (comme dans l'admin), les financeurs par leur nom.

## Garde-fous

- Le nom d'un financeur et ses liens ne vont qu'à ce financeur : ne jamais les montrer à un client.
- Une note de crédit copiée d'un financeur à l'autre ne doit pas nommer le premier : la relire avant `copier_note`.
- Pas d'envoi automatique aux financeurs : décision du lot 5 (`docs/transmission.md`).
- Email au client : `inviter_client` (après `confirmer: true`) et `demander_piece`, comme le bouton « Demander une pièce » de l'admin (même code, décision
  de Louis du 21/12/2026 : le client est prévenu tout de suite, plus seulement par les relances). Modèle
  `piece_demandee`, lien personnel vers le dossier, rien sur les financeurs. Pas d'email avant l'invitation du client.
  Hors production, l'email est redirigé vers la boîte du fondateur (`EMAIL_MODE`).
- Ni pièce d'identité ni RIB par le MCP : ce sont des pièces du contrat, déposées par le client.
- `creer_dossier` ne crée pas sans récapitulatif lu : un devis déposé doit avoir été lu avant la confirmation, et la
  lecture est gardée à côté du fichier (`imports/<user>/….lecture.json`) pour que le dossier soit identique à ce qui a été
  montré. À la création le devis est rangé dans le dossier de la société et la lecture effacée. Un récapitulatif
  abandonné laisse les deux fichiers dans `imports/<user>/`.
- Doublons : une société qui a déjà un dossier ouvert demande `malgre_dossier_ouvert: true` ; une affaire HubSpot ouverte
  (ou HubSpot injoignable) demande de choisir `affaire_hubspot` (id, lien ou « nouvelle »).
