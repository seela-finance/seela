# everlease — BP v2 (version simple) : note de lecture

23/11/2026. Modèle : `everlease-bp-v2.xlsx` (même dossier ; v0 et v1 conservées à côté). Horizon janvier 2027 → décembre 2029, montants HT, avant IS. Des rôles, pas de noms.

## Ce qui a été simplifié

- **Quatre modèles en escalier, un seul tableau de mix par année** : courtier → financement des ventes → cession de contrat (refinancement) → captive. Plus de « modes », plus de split par groupe de canaux. Chaque modèle a un premier mois possible ; avant, sa part du mix est ignorée.
- **Au plus six hypothèses par modèle**, trois canaux à quatre à six paramètres, huit lignes de coûts. L'onglet Hypothèses tient sur un écran et demi.
- **Captive à 0 par défaut** : hors séquence 2027–2029, elle reste dans le fichier pour mesurer ce qu'elle exigerait en fonds propres.

## Les quatre modèles, un dossier de 25 k€ (onglet « Unit economics »)

| Modèle | À l'origination | Plus tard | Total | Capital immobilisé | Ce qu'il faut pour y arriver |
|---|---|---|---|---|---|
| 1. Courtier | 1 275 € (5,1 %) | 0 | 1 275 € | 0 | Rien : c'est aujourd'hui |
| 2. Financement des ventes | 2 000 € (8,0 %) | +750 € de service −125 € de risque | 2 625 € (10,5 %) | 15 800 € pendant ~20 jours | Convention vendeur avec un financeur, facturer le matériel |
| 3. Cession de contrat | 2 597 € (10,4 %) | +750 € de fin de contrat −125 € | 3 222 € (12,9 %) | 15 800 € pendant ~20 jours | Cadre juridique de loueur, ligne de refinancement |
| 4. Captive | 0 | +1 500 € de marge sur 3 ans +750 € | 2 250 € (9,0 %) | 3 750 € pendant 3 ans | Véhicule dédié, dette, fonds propres |

Lecture : le financement des ventes double le revenu par dossier grâce à la remise fournisseur (5 %) et une majoration modérée (3 %), mais la majoration se paie dans le loyer. La cession rapporte davantage encore sans toucher au loyer du client : c'est l'écart entre le taux client (10 %) et le taux de refinancement (6,5 %). La captive étale et immobilise.

## Le client (onglet « Coût client », 25 k€, 36 mois)

| | Loyer | Taux effectif client tout compris | Lecture |
|---|---|---|---|
| Courtage Grenke, honoraires 2 % | 808 €/mois | 11,5 % | Acceptable |
| Courtage Corhofi (coefficient hypothèse) | 838 €/mois | 14,0 % | Profils refusés ailleurs |
| Courtage GreenLeaze (matériel rendu) | 975 €/mois | 25,1 % | Dossiers hors norme |
| Financement des ventes, majoration 3 % | 832 €/mois | 12,1 % | Acceptable |
| Financement des ventes, majoration 10 % | 888 €/mois | 16,8 % | Cher |
| Financement des ventes, majoration 20 % | 969 €/mois | 23,1 % | Très cher |
| Cession de contrat (coefficient Grenke) | 808 €/mois | 10,1 % | Identique au courtage, sans honoraires |
| Crédit bancaire 5,5 % | 755 €/mois | 5,5 % | Apport et ligne bancaire |

Règles : 2 % d'honoraires = +1,4 point de taux ; chaque point de majoration du prix = +0,65 point. Jusqu'à 3 % de majoration le client reste sous 13 %.

## Le volume à atteindre (onglet « Seuils »)

| Pour couvrir les charges fixes de… | Courtier Direct | Courtier Partenaires | Financement des ventes | Cession |
|---|---|---|---|---|
| Fin 2027 (5 k€/mois) | 110 k€/mois | 99 k€/mois | 67 k€/mois | 51 k€/mois |
| Fin 2028 (19,7 k€/mois, + un ops) | 429 k€/mois | 387 k€/mois | 263 k€/mois | 200 k€/mois |
| Fin 2029 (23,4 k€/mois, + un sales) | 509 k€/mois | 459 k€/mois | 312 k€/mois | 237 k€/mois |

Payer le fondateur 8 k€/mois en 2027 demande ≈ 210 k€ financés par mois au mix réel de décembre 2027 (137 k€ en pur financement des ventes).

## La trajectoire centrale (mix : 2027 100 % courtage ; 2028 40 % financement des ventes ; 2029 30 % financement des ventes + 30 % cession)

| | 2027 | 2028 | 2029 |
|---|---|---|---|
| Volume financé | 3,3 M€ (107 contrats) | 9,0 M€ (340) | 15,2 M€ (593) |
| Revenu net | 159 k€ | 553 k€ | 1 149 k€ |
| dont courtier / fin. des ventes / cession | 159 / 0 / 0 | 266 / 286 / 0 | 299 / 400 / 449 |
| Prise effective | 4,9 % | 6,2 % | 7,6 % |
| Variable commercial + charges fixes | 77 k€ | 292 k€ | 442 k€ |
| EBITDA | 74 k€ | 261 k€ | 707 k€ |
| Partenaires actifs fin d'année | 22 | 41 | 54 |
| Encours sous gestion fin d'année | 2,9 M€ | 9,6 M€ | 18,5 M€ |
| Besoin de financement, pic | 0 | ≈ 200 k€ | 573 k€ |

G1 (juin 2027) : 254 k€ financés dans le mois, 10 partenaires actifs, EBITDA mensuel +8 k€. Plancher atteint, cible 500 k€ non : il manque 10 contrats de 25 k€ par mois. Point bas de trésorerie : −6,6 k€ en janvier 2027. Le besoin de financement 2028–2029 est le portage du matériel (≈ 20 jours d'achats), à couvrir par une ligne court terme, pas un déficit d'exploitation.

## Scénarios

| | Bas | Central | Haut |
|---|---|---|---|
| Volume 2027 / 2028 / 2029 | 1,3 / 3,1 / 4,7 M€ | 3,3 / 9,0 / 15,2 M€ | 6,2 / 19,0 / 32,8 M€ |
| EBITDA 2027 / 2028 / 2029 | −1 / −37 / +27 k€ | 74 / 261 / 707 k€ | 185 / 768 / 1 849 k€ |
| Volume G1 | 105 k€ | 254 k€ | 473 k€ |

Le Bas ne tient que sans les deux embauches : aucune embauche tant que le volume mensuel ne couvre pas la grille « Seuils ». Même le Haut n'atteint pas 500 k€ en juin 2027.

## Les cinq hypothèses à valider (onglet « À valider »)

1. Dossiers par partenaire actif et par mois (1,0).
2. Acceptabilité des honoraires (2 % → 1 %) et test « 0 sur le canal Partenaires ».
3. Transformation dossier déposé → signé (40 % direct, 55 % partenaires).
4. Remise fournisseur (5 %) et majoration acceptable (3 %) en financement des ventes.
5. Taux de refinancement en cession (6,5 %) : existence d'un refinanceur pour un nouvel entrant, et recours exigé.
