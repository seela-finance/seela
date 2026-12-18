# Serveur MCP « Transmission »

Piloter depuis Claude ce que l'équipe fait depuis la fiche dossier, section Financeurs : ajouter un financeur,
joindre la note de crédit, créer le lien de partage et le message, noter l'envoi puis la réponse.
Mêmes règles que les boutons de l'admin (le code est partagé : `lib/transmission-ops.ts`), même journal
(`admin_events`), même synchro HubSpot. **Aucun email ne part** : Claude prépare le message (par exemple en brouillon
Gmail), la personne l'envoie, puis Claude appelle `marquer_envoye`.

## Adresse et accès

- `POST https://www.everlease.fr/api/mcp` (transport HTTP MCP, réponses JSON, sans session).
- `Authorization: Bearer <EVERLEASE_MCP_TOKEN>`.
- Les actions sont faites et journalisées au nom du membre `EVERLEASE_MCP_ADMIN_USER_ID` (uuid de `auth.users`),
  qui doit avoir le droit « décider des dossiers » (rôle admin). Sans l'une des deux variables, la route répond 503 ou 403.
- Le jeton donne les droits d'un admin sur la transmission : il ne se colle jamais dans une conversation, un fichier
  versionné ou un ticket. Le changer dans Vercel suffit à couper l'accès.

## Mise en place

1. Générer un jeton : `openssl rand -base64 32`.
2. Vercel (projet de prod) : poser `EVERLEASE_MCP_TOKEN` et `EVERLEASE_MCP_ADMIN_USER_ID`, en Production
   (et en Preview pour tester sur le staging, avec l'uuid du membre sur le staging), puis redéployer.
3. Claude Code : `claude mcp add --transport http everlease https://www.everlease.fr/api/mcp --header "Authorization: Bearer $EVERLEASE_MCP_TOKEN"`
   (le jeton lu depuis une variable du shell, pas tapé en clair).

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
