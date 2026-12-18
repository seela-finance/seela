# Serveur MCP « Transmission »

Piloter depuis Claude ce que l'équipe fait depuis la fiche dossier, section Financeurs : ajouter un financeur,
joindre la note de crédit, créer le lien de partage et le message, noter l'envoi puis la réponse.
Mêmes règles que les boutons de l'admin (le code est partagé : `lib/transmission-ops.ts`), même journal
(`admin_events`), même synchro HubSpot. **Aucun email ne part** : Claude prépare le message (par exemple en brouillon
Gmail), la personne l'envoie, puis Claude appelle `marquer_envoye`.

## Adresse et accès

- `POST https://www.everlease.fr/api/mcp` (transport HTTP MCP, réponses JSON, sans session).
- **Un jeton par membre de l'équipe** : `Authorization: Bearer <jeton>`. Les actions sont faites et journalisées au nom
  de ce membre, qui doit avoir le droit « décider des dossiers » (rôle admin) ; sinon 403.
- Vercel ne garde que l'empreinte de chaque jeton : `EVERLEASE_MCP_KEYS` = entrées `<user_id>:<sha256 hex du jeton>`
  séparées par des virgules. Sans la variable, la route répond 503 ; jeton inconnu, 401.
- Couper l'accès d'une personne : retirer son entrée de `EVERLEASE_MCP_KEYS` et redéployer.
- Un jeton donne les droits d'un admin sur la transmission : il se transmet par le gestionnaire de mots de passe,
  jamais dans une conversation, un email, un fichier versionné ou un ticket.

## Mise en place

Pour chaque membre :

1. `node scripts/mcp-key.mjs <user_id>` (le `user_id` de la table `admins`, sur la base concernée) : affiche le jeton
   et l'entrée à ajouter.
2. Vercel : ajouter l'entrée à `EVERLEASE_MCP_KEYS` (Production ; Preview pour le staging, avec l'id du staging),
   puis redéployer.
3. Remettre le jeton à la personne. Elle le range dans une variable de son shell (par exemple dans `~/.zshrc` :
   `export EVERLEASE_MCP_TOKEN=…`), puis branche le serveur dans Claude Code :
   `claude mcp add --transport http --scope user everlease https://www.everlease.fr/api/mcp --header "Authorization: Bearer $EVERLEASE_MCP_TOKEN"`
4. Vérifier : dans Claude, `/mcp` doit montrer « everlease » connecté ; « liste les dossiers en cours » appelle `dossiers`.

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

Les dossiers se désignent par leur référence `C-XXXX-XXXX` (comme dans l'admin), les financeurs par leur nom.

## Garde-fous

- Le nom d'un financeur et ses liens ne vont qu'à ce financeur : ne jamais les montrer à un client.
- Une note de crédit copiée d'un financeur à l'autre ne doit pas nommer le premier : la relire avant `copier_note`.
- Pas d'envoi automatique : décision du lot 5 (`docs/transmission.md`).
