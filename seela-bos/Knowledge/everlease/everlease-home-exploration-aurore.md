---
name: everlease-home-exploration-aurore
description: "Exploration design de la home everlease du 24/11/2026 (canvas Design à part) : ambiance « Aurore » validée par Louis, ce qu'il a tranché sur le contenu, et sa règle sur les faux témoignages et faux logos"
---

Le 24/11/2026, après comparaison avec le concurrent alternativefinancement.com, Louis a demandé une exploration design de la home « plus humaine, plus de contrastes et de couleurs », dans l'esprit de hyperline.co, harvey.ai, pigment.com, waniwani.ai et panora.co (produit montré sur fond dégradé, positionnement tech + humain), **sans toucher aux typos ni aux couleurs validées**. Canvas Design : https://claude.ai/artifact/NymV7uWPqbSzTP9pCjRJnM (artboards `Main.dc.html` = home, `QuiSommesNous.dc.html` = page à propos). **En production depuis le 24/11/2026** : home et `/qui-sommes-nous` (PR #153, mise en prod #154), puis les autres pages marketing et `CLAUDE.md` (PR #156, mise en prod #157). Dans le code, les libellés de secteur sont en minuscules après le premier mot (« Sécurité et télésurveillance »), comme le reste du site, alors que Louis les avait écrits avec des majuscules.

Décisions de Louis (24/11/2026) :
- Ambiance des fonds **« Aurore » validée** : dégradés faits du cobalt, de l'accent clair et de la crème `#FFF4E5` de la palette. Cela contredit trois règles du design system v2 (pas de dégradé, pas de photo, pas d'ombre hors modale) : à faire évoluer dans le design system si la piste part en code.
- Hero : la ligne des produits (location financière, crédit-bail, LLD, LOA, lease-back) remplace « Aucune carte ni RIB ».
- Dire **« notre équipe »** et non « l'expert » dans les blocs de contenu. Il ne veut pas apparaître en personne pour l'instant.
- Retirer les étiquettes « Exemple illustratif » des visuels. J'ai gardé de mon propre chef une ligne discrète « Montants indicatifs, hors assurance et services. Sous réserve d'acceptation du dossier par le financeur. » sous les blocs chiffrés ; il ne l'a pas contestée.
- « Comment ça marche » en trois cartes côte à côte. Bloc « Pour qui » retiré. « Qui sommes-nous » sur une page à part, liée dans le pied de page (société de location cédée, loueur indépendant, sans nommer Cleaq ni Finaho ; Louis ne veut pas de chiffres en gros : seuls « plus de 10 ans d'expérience » et « plus de 2 000 entreprises équipées » restent, en petit, et l'année 2024 est retirée). La question « Combien coûte everlease ? » est retirée de la FAQ.
- Secteurs « à la une » dans cet ordre : CHR, santé et bien-être, sécurité, industrie ; photos en noir et blanc dans un cadre dégradé, avec icône, nom du secteur et lien ; puis les douze pictos de la landing.
- Financeurs désignés par leur **type** (« Banque », « Loueur spécialisé », « Loueur indépendant ») avec un pictogramme, plus de « Financeur A / B ».

**Règle confirmée par Louis ce jour-là** : pas de témoignage client inventé ni de faux logo ou faux nom de financeur sur le site. Il avait proposé quatre légendes fictives (prénom, région, montant) sous des photos de banque d'images, puis y a renoncé après explication du risque (« tu as raison »).

**Why:** la preuve est le point faible de la home (ni avis, ni chiffres), et Louis cherche à la compenser par le design et par le parcours des fondateurs ; il accepte un peu de mise en scène, mais pas ce qui se fait passer pour un vrai client ou un vrai partenaire.
**How to apply:** repartir de ce canvas pour toute suite sur la home ; si un contenu ressemble à une preuve (client, avis, logo, chiffre), ne l'écrire que s'il est vrai, sinon le présenter comme un exemple ou le laisser « À compléter ». Voir [everlease-design-system-v2](everlease-design-system-v2.md), [sales-materials-everlease](sales-materials-everlease.md).
