# Lot 4 · Dossier assisté

Maquette validée par Louis le 14/12/2026. Après l'appel, l'équipe crée le dossier du client dans `/admin`, le client reçoit un lien, ne dépose que ce qui manque, et le dossier part tout seul quand la dernière pièce est validée.

## Parcours

1. **Création** (`/admin/dossiers/nouveau`, droit `decide_requests`) : SIREN (lecture du registre public), contact, besoin (matériel, montant HT, durée), devis reçu, situations, pièces en plus, responsable, lien de l'affaire HubSpot. Deux boutons : « Créer sans inviter » et « Créer et inviter le client ».
2. **Invitation** : email « Votre dossier est prêt » avec la liste des pièces à déposer et un lien personnel (`/invitation/<jeton>`, 30 jours, un seul usage). Le client crée son espace avec l'email invité et rejoint la société du dossier.
3. **Dépôt** (`/app/offres/<id>`) : tant que le dossier est en préparation, la page montre la jauge, « À faire », « Pour renforcer » et les pièces reçues. Le parcours `/app/nouveau` et la route de soumission refusent un dossier assisté.
4. **Validation** : sur la fiche admin, l'équipe valide, refuse (email avec lien vers le dossier), retire une demande, demande une pièce de plus ou dépose un fichier reçu par email (validé d'office).
5. **Complétude** : à la validation (ou dispense, retrait, dépôt par l'équipe) qui rend le dossier complet, il passe de `draft` à `submitted`, avec `completed_at`, puis le matching et l'analyse crédit tournent. Le client reçoit l'email « Dossier complet ».

## Partir du devis reçu

Maquette validée par Louis le 15/12/2026 (`docs/maquettes/nouveau-dossier-devis.html`). Un devis reçu par email devient un dossier sans ressaisie :

- **Dépôt** : le haut du formulaire reçoit le devis (ou une facture). Le fichier part dans `documents/imports/<équipier>/`, Claude le lit (`lib/quote-reading.ts`, même lecture que l'app client, un appel par dépôt), puis le fichier temporaire est retiré.
- **Pré-remplissage** (`lib/quote-prefill.ts`) : SIREN du client (jamais celui du fournisseur ; sinon recherche au registre par le nom lu), email, matériel résumé, lignes à cocher. Le montant HT suit les lignes cochées et le serveur le recalcule (`parseQuoteField`). Une facture coche « Lease-back » et devient la pièce « facture d'origine ». Les champs lus portent « lu sur le devis » ; ce que l'équipe a saisi n'est jamais écrasé.
- **En base** : les lignes du devis (cochées ou non) dans `line_items`, fournisseur et références sur le dossier, le fichier validé d'office.
- **Garde-fous** : « Saisir à la main » ignore la lecture et garde le fichier ; un dossier encore ouvert pour la même société est signalé ; une affaire HubSpot ouverte de la société sans dossier est proposée au rattachement (sinon l'affaire est créée, voir `docs/hubspot.md`).

## Pièces

- **Profil** : la pièce nécessaire du profil (dernière liasse, ou prévisionnel pour une jeune société), lue dans les pièces de la société, sert aussi aux dossiers suivants.
- **Dossier** (`request_pieces`) : le devis, puis les pièces des situations, puis les ajouts de l'équipe (avec un motif montré au client). Une pièce propre au dossier (devis, plan de financement, facture d'origine, photos…, `perRequest` dans `lib/pieces.ts`) se rattache à son document par `company_documents.request_piece_id` et ne remplit jamais le profil. Une pièce du profil demandée par l'équipe (Kbis, situation…) se lit dans le profil.
- **Situations** : montant au-delà de 100 000 € HT et société de moins de deux ans sont cochés d'office ; lease-back, occasion et caution à la main.

## Relances

- Relance 1 à J+2 ouvrés, relance 2 à J+5 ouvrés, à 9 h (cron `/api/cron/relances-dossiers`, 8 h UTC du lundi au vendredi). Chaque action du client (ouverture de l'espace, dépôt) repousse la suivante. Deux au plus.
- Seulement pour un dossier assisté invité, en préparation, avec quelque chose à déposer, sans pause (`reminders_paused_at`). Les anciennes demandes n'ont ni `assisted_at` ni `invited_at` : aucune relance ne peut partir sur elles, et la migration ne remplit rien.
- La relance 2 propose de répondre à l'email avec ses disponibilités (pas de lien d'agenda).
- **Pièce demandée** (depuis le 21/12/2026) : quand l'équipe demande une pièce sur un dossier dont le client est déjà invité (bouton « Demander une pièce » ou outil MCP `demander_piece`), un email « une pièce de plus pour votre dossier » part tout de suite (modèle `piece_demandee`, lien personnel vers le dossier). Avant l'invitation, rien ne part : l'invitation liste la pièce. Une pièce du profil déjà attendue (la dernière liasse) n'est pas ajoutée deux fois : l'email sert de relance.

## Hors périmètre

- Pas de lecture IA du devis à la création (montant et matériel saisis par l'équipe).
- Pas d'email dédié pour une pièce périmée : ce qui manque est couvert par les relances.
- HubSpot : voir docs/hubspot.md (import d'une affaire, étapes poussées par l'app).
- Pièces par financeur : repoussées.

## Mise en prod

La migration `20261215100000_dossier_assiste.sql` passe **avant** le code : `PIECE_COLUMNS` lit `company_documents.request_piece_id`.
