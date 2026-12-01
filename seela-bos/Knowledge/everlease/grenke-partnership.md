---
name: grenke-partnership
description: "Grenke (contact Florent Loisel) = 1er leaser qualifié le 09/11/2026 ; conditions, commission 2 %, barème renvoyé mi-novembre à analyser et intégrer"
---

Call du 09/11/2026 avec Florent (Grenke ; Granola transcrit « GrainQ/GreenQ »). Florent est aussi actionnaire de Cleaq (transcrit « Clic »), plus opérationnel.

- Grenke finance tout sauf véhicules immatriculés ; pas de crédit-bail (orienté banque). Vente directe (client arrive avec son devis) = 10 % de leur business, plus prudent qu'en apport fournisseur.
- Paiement direct au fournisseur à réception du matériel, acompte max 30 %, fournisseurs FR/UE en euros uniquement. Matériel pur OK, prestations/hébergement longs à risque.
- Commission apport pur bridée à 2 % (4 % en apporteur classique) → everlease se rémunère surtout via des frais fixes client (idée : 1 000 € jusqu'à 50 k€, puis 2,5 %, puis 3,8 %).
- Barème indicatif à recevoir : 24/36/48/60 mois, 2-3 secteurs pour commencer, au prix Grenke, prudent (pas déceptif).
- Périmètre (précisé par Louis le 16/11/2026) : Grenke finance tout le matériel, confirmé dans l'Excel renvoyé par Florent ; un peu de service au cuisiniste passe, généralement 10 à 15 % du contrat. Valeur résiduelle : 1 % en cession de contrat, pour faciliter la reprise par le distributeur ; en vente directe, la pratique de fin de contrat est la question à poser à Florent (VR, rachat, restitution, prolongation). Ne pas reposer la question des devis mixtes.
- Risque (précisé par Louis le 16/11/2026) : Grenke sait étudier les entités en création et analyser l'environnement d'une entreprise pour prendre certaines filiales ou sociétés du groupe en caution. Ne pas reposer la question de l'ancienneté minimale.
- Pas d'immatriculation ORIAS/IOBSP selon Florent pour de la location financière en apport pur — zone grise reconnue, à vérifier.

**Prochaines étapes (au 09/11/2026)** : Louis envoie un mail récap + infos de sa SARL ; Florent envoie barème + convention d'apporteur commissionnée et crée la fiche partenaire ; Florent présentera Geoffroy de Panafieu (nouveau DG Cleaq), relance début 2027.

Voir everlease-first-inbound-lead (fiche lead, hors git).

**Barème reçu (mail de Florent Loisel, mi-novembre 2026, transmis par Louis le 16/11)** : grille Grenke « attitrée » everlease, **2 % de commission incluse**, coefficients mensuels en % du montant financé HT, par tranche de montant (€) et durée (mois). Florent a aussi renvoyé le gabarit Excel complété (familles de matériel) : Louis l'a mis dans la session « intégration leaser sur everlease », c'est elle qui l'intègre dans l'app.

| Durée | 500–2 500 | 2 500–5 000 | 5 000–12 500 | 12 500–25 000 | 25 000–37 500 | 37 500–50 000 | 50 000–350 000 |
|---|---|---|---|---|---|---|---|
| 18 | 6,20 | 6,18 | 6,16 | 6,14 | 6,13 | 6,12 | 6,09 |
| 24 | 4,79 | 4,74 | 4,74 | 4,73 | 4,72 | 4,71 | 4,69 |
| 30 | 3,85 | 3,83 | 3,81 | 3,79 | 3,78 | 3,77 | 3,74 |
| 36 | 3,28 | 3,24 | 3,24 | 3,23 | 3,21 | 3,19 | 3,17 |
| 42 | 2,92 | 2,90 | 2,88 | 2,87 | 2,85 | 2,84 | 2,82 |
| 48 | 2,57 | 2,56 | 2,55 | 2,53 | 2,52 | 2,51 | 2,49 |
| 54 | 2,35 | 2,30 | 2,27 | 2,26 | 2,24 | 2,23 | 2,21 |
| 60 | 2,13 | 2,11 | 2,09 | 2,07 | 2,06 | 2,05 | 2,02 |
| 63 | 2,02 | 2,00 | 1,98 | 1,96 | 1,95 | 1,94 | 1,93 |

Lecture : 36 mois sur 12 500–25 000 € = 3,23 %/mois, soit 116 % du montant sur la durée, taux implicite d'environ 10 % l'an commission comprise. Question ouverte à poser à Florent : everlease peut-il majorer le coefficient et encaisser l'écart (surcommission), et jusqu'où ? Panel complet : [panel-leasers](panel-leasers.md).

**16/11/2026** : business model validé par Louis (2 % Grenke + 2 % de majoration + frais de dossier client en direct). Texte de réponse remis à Louis dans la session (un brouillon Gmail intermédiaire existe sur le fil « RE: apport d'affaires », à supprimer ou ignorer) avec quatre points : surcommission par majoration (plafond, versement), conditions des 4 % apporteur classique, frais de dossier Grenke côté client, fin de contrat et valeur résiduelle en vente directe, plus facturation des commissions et convention. À envoyer par Louis.

**Intégration dans l'app (16/11/2026)** : PR #82 (anonymat des financeurs, deux migrations : colonnes AVANT le déploiement, verrouillage APRÈS), #83 (barème `leaser_rate_grid`, conditions, éligibilité, seed Grenke actif, leasers fictifs BNP/SG/CA désactivés), #84 (onglet /admin/leasers + simulateur), #85 (barème côté client). **En prod depuis le 16/11/2026** (release #87, avec le correctif #86 ; les deux scripts SQL appliqués par Louis, lecture publique des leasers vérifiée fermée, aucune erreur runtime). Grenke en base : majoration 0 (à passer à 2 % sur sa fiche quand Florent valide), frais client 1,5 % min 490 max 2 500 €, ancienneté min 0 provisoire, 11 conditions « À compléter ». Vu par le client : « Financeur X · Banque ».

**Réponse de Florent du 19/11/2026 (mail, transmis par Louis)** :
1. **Pas de majoration du coefficient** : Grenke ne fonctionne qu'en commission sur le montant financé, « jusqu'à 2 % de mémoire, à voir ». La pile « 2 % + 2 % de majoration » ne tient pas chez Grenke ; la question des conditions des 4 % « apporteur classique » n'a pas été répondue, à reposer.
2. **Aucun frais de dossier Grenke côté client** (donc les frais everlease 1,5 % ne font pas doublon). Mécanique : **loyer intermédiaire** de la réception du matériel à la fin du trimestre civil, puis loyers pleins. **Grenke Protect** (garantie) appliqué par défaut, prélevé à la mise en place puis chaque 1er janvier pour l'année ; annulable ou remboursable sur présentation de l'attestation d'assurance du client. À faire figurer dans les offres (« hors assurance et services ») et dans les conditions Grenke de l'admin.
3. **Fin de contrat en vente directe**, deux solutions, Florent confirmera laquelle : **VR à 1 % au profit d'everlease** (marge possible à la revente au client) OU un loyer supplémentaire facturé au client pour clore le contrat.

**Conséquence** : sur Grenke, prise = 2 % commission + frais client 1,5 % en direct (≈ 3,5 %) et 2 % seul en canal distributeur ; l'objectif de 5 % passe par d'autres leasers (BNP, Leasecom, Corhofi, GreenLeaze 6 %), par les 4 % apporteur classique si accessibles, et par la VR 1 % comme marge de sortie. Les exemples des decks (coef majoré, ex. 3,29 → 790 €) sont à ramener au barème Grenke pur (3,23 → 775 €) et le paramètre majoration de la grille xlsx à 0.
