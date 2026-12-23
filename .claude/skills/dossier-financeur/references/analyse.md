# Analyse du preneur : méthode et calculs

## Sources, dans cet ordre

1. **Pièces du client** (dossier `pieces/`) : liasses, comptes annuels, situations, Kbis, devis, relevés.
2. **Annuaire des Entreprises** (`https://recherche-entreprises.api.gouv.fr/search?q=<SIREN>`, gratuit, sans clé) : date de création, NAF, effectif, dirigeants, établissements, autres sociétés des dirigeants.
3. **Comptes déposés au greffe** (Pappers, data.inpi.fr) : bilans et, quand ils sont publiés, comptes de résultat ; rapports de gestion pour le chiffre d'affaires si le compte de résultat est confidentiel.
4. **BODACC** (`bodacc-datadila.opendatasoft.com`) : procédures collectives, cessions, modifications de capital. Rien trouvé → tag « Sans procédure ».
5. Site web et presse pour l'activité et les clients, seulement s'ils sont publiés.

Chercher avant de demander au client : chaque référence de devis, chaque fournisseur, chaque société liée est d'abord qualifiée par recherche. On ne pose au client que les questions dont la réponse n'est pas publique.

## Règles de vérité

- Chaque chiffre de la note vient d'une pièce ou d'une source publique, citée dans la ligne « Sources » sous le tableau. Rien d'estimé sans le dire.
- Ce qui manque reste visible : colonne vide avec « n.c. », point d'attention « En cours », pièce « à suivre ». On n'invente pas un exercice.
- Les faiblesses sont écrites dans la note avec leur explication (année de recrutement, exercice long, exceptionnel). Un financeur qui les découvre seul ne fait plus confiance à la note.
- Une situation intermédiaire est présentée comme provisoire et ne remplace jamais les comptes clos.
- Ne pas citer de client du preneur qui ne soit pas publié par le preneur lui-même (rapport de gestion, site).

## Tableau sur trois exercices

Prendre les trois derniers exercices clos ; signaler un exercice qui ne fait pas 12 mois.

| Ligne | Calcul |
|---|---|
| Capitaux propres / total bilan | capitaux propres ÷ total du bilan |
| Dettes totales | total des dettes du passif (hors provisions) |
| Dettes totales / capitaux propres | dettes totales ÷ capitaux propres, en « x » avec deux décimales |
| Dettes bancaires | emprunts et dettes auprès des établissements de crédit (y compris concours courants) |
| Dettes financières diverses | emprunts et dettes financières divers, dont comptes courants d'associés |
| Dettes financières nettes / capitaux propres | (dettes bancaires + dettes financières diverses − trésorerie) ÷ capitaux propres |
| Résultat d'exploitation + dotations | résultat d'exploitation + dotations aux amortissements et provisions |

Si les capitaux propres sont négatifs ou quasi nuls, le dire en tête des constats et chercher la caution ou le montage qui porte le dossier.

## Capacité de remboursement

- Capacité = résultat courant avant impôt + dotations aux amortissements (intérêts déjà déduits).
- Annuités existantes = part à moins d'un an des emprunts bancaires à plus d'un an à l'origine (annexe « état des échéances des dettes »).
- Loyers annuels = loyer mensuel HT × 12, pour chaque durée.
- **Couverture = capacité ÷ (annuités existantes + loyers annuels)**, deux décimales. Au-dessus de 1,5 x : confortable ; entre 1,2 et 1,5 x : à argumenter ; sous 1,2 x : le dossier repose sur une caution ou des comptes plus récents, le dire.
- Poids du contrat = loyers annuels ÷ capacité, en %.
- Sous le tableau, dire ce qui est exclu (exceptionnel, renouvellement des investissements, concours courants, compte courant d'associés).

Contrôle : sur CEC RAILWAY, 177 589 ÷ (109 283 + 6 816) = 1,53 x à 36 mois.

## Loyers

Loyer mensuel HT = montant HT × coefficient (en %) ÷ 100, arrondi au centime. La tranche du barème se lit sur le montant financé. Pour un financeur sans barème, reprendre les coefficients Grenke comme « coefficients de marché » et le dire.

## Le matériel

Regrouper les lignes des devis par famille (4 à 6 familles), avec fournisseur, quantités et références exactes, montant HT et part du total. Isoler les prestations, le matériel d'occasion, les petites fournitures (qu'on peut proposer de retirer). Vérifier sur chaque devis : destinataire = preneur (sinon « À réémettre »), date de validité, acompte (30 % maximum chez Grenke), devis déjà signé ou matériel déjà livré (refacturation, lease-back ou exclusion).
