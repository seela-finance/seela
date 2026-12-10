# Mail d'envoi au financeur

Un fichier `mail-<financeur>.md` par financeur dans le dossier. Louis l'envoie lui-même : Claude ne l'envoie jamais.

```
À : {{contact}}
Objet : Dossier everlease · {{PRENEUR}} · {{montant arrondi}} k€ · {{demande de pré-accord | cotation et pré-accord}}
PJ : note de présentation everlease, {{pièces, dans l'ordre des annexes de la note}}

{{Bonjour Marco, | Salut Florent,}}

{{Une phrase de contexte : nouveau dossier, ou lien avec le précédent retour du financeur.}}

{{FORME RAISON SOCIALE}}, {{activité}}, créée en {{année}}, {{effectif}} salariés. Besoin : {{montant}} € HT de {{matériel}}, {{fournisseurs}}, {{durées}}.

{{Trois ou quatre chiffres : trajectoire, fonds propres, endettement, résultat, avec le point faible dit franchement.}} {{Ce qui manque et quand il arrive.}}

{{OPTIONNEL : les points à régler avant un accord ferme, en une phrase.}}

Ce que j'attends de {{toi | vous}} :
1. {{Reprendre la section 05 de la note.}}
2. …

{{AUTRES que Grenke : Commission everlease sur ce dossier : x %, à intégrer au montant financé (soit environ … € HT financés).}}

{{OPTIONNEL : une question en cours sur le partenariat.}}

{{Merci, | Bien à vous,}}
Louis
```

Exemples réels : `seela-bos/Output/everlease-dossier-cec-railway/mail-florent-grenke.md` et `mail-corhofi.md`.
