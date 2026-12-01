---
name: everlease-design-system-v2
description: "Toute UI everlease suit le design system v2 dans sa version « Aurore » (24/11/2026) : scènes en dégradé, cartes produit flottantes, photos noir et blanc, financeurs par type ; où sont les règles et le code de référence"
---

La direction artistique everlease est la **v2 « Aurore »**, validée par Louis le 24/11/2026 et en production le même jour (home, `/qui-sommes-nous`, `/distributeurs`, Solutions, Secteurs, Métiers, blog). Elle remplace la v2 stricte du 04/11/2026 sur trois points : les dégradés, les photos et les ombres sont maintenant permis, dans un cadre précis.

Où lire les règles :
- Design system publié : https://claude.ai/artifact/BX7SB7wifkP34DFQkXzgnv (`project/README.md`, `project/tokens.json`, carte `components/Stage/README.md` pour les dégradés).
- `CLAUDE.md` du dépôt, section « Design system (v2 « Aurore » — obligatoire) » : committée le 24/11/2026 (avant cette date, la version suivie par git décrivait encore la charte v1 ; seule la copie locale du dossier principal portait la v2).
- Code de référence : `seela-app/components/landing/LandingPage.tsx` et le bloc « Design « Aurore » » de `seela-app/app/landing.css` (tokens `--g-hero`, `--g-soft`, `--g-dark`, `--g-vivid`, `--shadow-float` ; classes `.stage`, `.float`).

Essentiel : papier froid #F2F3F4, encre #141517, cobalt #1F3BFF ; Bricolage Grotesque 600 (titres), Inter (texte), JetBrains Mono (montants, kickers) ; boutons en pilule avec petite jauge. Le produit se montre en cartes d'interface posées sur une **scène en dégradé** faite uniquement de la palette (cobalt, accent clair, accent doux, crème #FFF4E5, sombre) ; ombre seulement sous ces cartes et sous la modale ; photos en noir et blanc dans un cadre arrondi ; deux blocs sombres au plus par page ; « notre équipe » plutôt que « l'expert ».

Règles de vérité : financeurs désignés par leur type (« Banque », « Loueur spécialisé »), aucun délai de financement promis, pas d'intégration affichée, « Montants indicatifs, hors assurance et services. Sous réserve d'acceptation du dossier par le financeur. » sous chaque bloc chiffré, et rien d'inventé qui se présente comme une preuve (témoignage, client, avis, logo, chiffre).

**Why:** Louis veut que la charte s'applique dans n'importe quelle session, sans qu'il ait à le rappeler ; il trouvait la v2 stricte trop froide pour la cible et voulait plus d'humain, de contraste et de couleur.
**How to apply:** avant de coder une interface everlease, lire le README du design system et partir de la home ; si le code existant contredit Aurore, migrer le code. `globals.css` (app authentifiée) n'a pas encore reçu les scènes en dégradé. Voir [everlease-home-exploration-aurore](everlease-home-exploration-aurore.md), [everlease-design-system-artifact](everlease-design-system-artifact.md), [brand-rebrand-everlease](brand-rebrand-everlease.md).
