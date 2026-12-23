---
name: dossier-financeur
description: Prépare un dossier client à envoyer aux financeurs (Grenke, Corhofi, autres leasers) - rassemble et vérifie les pièces, analyse les comptes du preneur, rédige la note de présentation everlease (note de crédit A4, design system v2) avec une version par financeur, génère les PDF et le mail d'envoi. À utiliser quand on dit « /dossier-financeur », « prépare la note de crédit », « monte le dossier pour Grenke / Corhofi », « on envoie ce dossier aux financeurs ».
---

# Dossier financeur

But : qu'un financeur puisse donner un **pré-accord de principe** à la lecture d'une note de 3 à 4 pages, sans revenir vers nous pour des questions de base. La note dit ce qui rassure et ce qui fragilise, chiffres sourcés.

**Claude prépare, Louis relit et envoie.** Claude n'envoie jamais de mail à un financeur et ne publie jamais la note en artefact ni en ligne (données confidentielles du client).

Références de la skill, à lire avant de rédiger :
- `references/gabarit-note.html` : le gabarit de la note (structure, styles, variantes par financeur en commentaires).
- `references/financeurs.md` : ce que chaque financeur attend, ce qu'ils nous ont appris. **Le lire à chaque fois.**
- `references/analyse.md` : sources, règles de vérité, calculs (ratios, capacité de remboursement, loyers).
- `references/mail.md` : le mail d'envoi.

Exemples réels à imiter pour le ton et la densité : `seela-bos/Output/everlease-dossier-cec-railway/` (société établie, comptes clos) et `seela-bos/Output/everlease-dossier-fanny/` (société en création portée par un groupe, avec organigramme et caution).

## 1. Cadrer (2 minutes)

Demander seulement ce qu'on ne sait pas déjà (mémoire du lead, `seela-bos/Core/`, HubSpot) :
- le preneur (raison sociale ou SIREN) et le lead d'origine ;
- les **financeurs visés** (un ou plusieurs) ;
- le montage (location financière, crédit-bail, lease-back ; vente directe ou apport fournisseur) et les durées demandées ;
- où sont les pièces (dossier local, pièces jointes Gmail, upload dans l'app).

Créer `seela-bos/Output/everlease-dossier-<preneur>/` avec un sous-dossier `pieces/`. Nommer les pièces clairement (`<PRENEUR>-comptes-JJ-MM-AAAA.pdf`, `Devis-<fournisseur>-<référence>.pdf`, `Kbis-<PRENEUR>-JJ-MM-AAAA.pdf`).

## 2. Rassembler et vérifier les pièces

Lire chaque pièce en entier. Faire la liste : ce qu'on a, ce qui manque, ce qui pose problème.

Minimum pour une note : devis (ou facture), identité du preneur, **trois derniers comptes clos** (ou ceux de la société qui porte le risque si le preneur est en création). Le reste peut être « à suivre ».

Sur chaque devis : destinataire = preneur, validité, acompte, devis déjà signé, matériel déjà livré, occasion, part de prestations. Chaque anomalie devient un point d'attention de la section 04.

Compléter par la recherche publique (`references/analyse.md`) avant de poser une question au client. Si des pièces manquent vraiment, proposer à Louis la liste à demander au client et continuer avec ce qu'on a.

## 3. Analyser

Suivre `references/analyse.md` : tableau sur trois exercices, constats, capacité de remboursement à chaque durée, tableau du matériel, points d'attention. Partir des comptes clos, fonds propres et endettement en tête.

Avant de rédiger, donner à Louis en quelques lignes : la lecture du dossier (solide, à argumenter, fragile), le montage proposé, les points faibles et comment la note les traite, le ou les financeurs les plus adaptés. Attendre son accord sur l'angle s'il y a un vrai choix (caution, montage, financeur).

## 4. Rédiger la note

Copier `references/gabarit-note.html` vers `seela-bos/Output/everlease-dossier-<preneur>/note-credit-<preneur>-<financeur>.html` (un fichier par financeur), remplir chaque `{{…}}`, supprimer les blocs optionnels inutiles et **tous les commentaires**.

Style :
- Français simple et précis, phrases courtes, ton de pair à pair avec un analyste crédit. Pas de superlatif, pas de « les meilleures conditions ».
- Chiffres en JetBrains Mono (classes déjà en place), espaces insécables, virgule décimale, « x » pour les multiples.
- Les constats commencent par une phrase en gras qui se lit seule.
- 3 à 4 pages A4. Si ça déborde, couper dans le texte, pas dans les chiffres.

Version par financeur : n'adapter que ce que `references/financeurs.md` liste (en-tête, 2e chiffre clé, phrase des loyers, section 05, pied de page). Relire chaque version en cherchant le nom d'un autre financeur : il ne doit y en avoir aucun.

## 5. Générer les PDF et vérifier

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --no-pdf-header-footer --print-to-pdf="<dossier>/everlease-note-credit-<preneur>-<financeur>.pdf" "file://<dossier>/note-credit-<preneur>-<financeur>.html"
```

Ouvrir le PDF (Read) et vérifier : nombre de pages, aucun `{{` restant, aucun tableau ni bloc coupé en bas de page, polices chargées (Bricolage pour le titre). Corriger les coupures avec les classes `keep` (garder ensemble) ou `pb` (saut de page avant).

Contrôles chiffrés avant de rendre la main : total du matériel = somme des lignes = montant des devis ; parts = 100 % ; loyers = montant × coefficient ; ratios et couverture recalculés une seconde fois.

## 6. Mail et passage de relais

Écrire `mail-<financeur>.md` selon `references/mail.md`, avec la liste exacte des pièces jointes (la note en premier : elle a déjà été oubliée une fois).

Rendre à Louis : les chemins des PDF et des mails, les points qu'il doit trancher (commission, montage, pièces à demander au client), et ce qui reste « à suivre ».

Après l'envoi, noter dans `seela-bos/Core/Journal.md` : date, financeur, montant, demande. **Quand un financeur répond** (accord, refus, questions, pièces demandées), ajouter ce qu'il nous apprend dans `references/financeurs.md` : c'est ce qui rend la note suivante meilleure.
