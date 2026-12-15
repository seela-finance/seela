# HubSpot ↔ admin

Décidé avec Louis le 16/12/2026 : **HubSpot suit la vente, l'admin suit le dossier**, reliés par l'id de l'affaire (`financing_requests.hubspot_deal_id`, une affaire = un dossier au plus).

## Dans HubSpot

Le lead, le RDV et la relation restent dans HubSpot. Une affaire qui passe « Dossier à monter » a ensuite un dossier dans l'admin.

## Créer un dossier depuis une affaire

`/admin/dossiers/nouveau` liste les affaires du pipeline « Clients finaux » qui sont encore ouvertes et n'ont pas de dossier :
- étapes RDV planifié, Dossier à monter, Dossier envoyé et Offres transmises ;
- au plus 100 affaires, les plus récentes d'abord.

« Créer le dossier » pré-remplit le formulaire :
- société et SIREN (puis lecture du registre) ;
- premier contact associé ;
- montant ;
- durée souhaitée ;
- matériel, tiré du nom « Société · Matériel ».

Ce qui manque dans HubSpot reste vide.

Sans passer par la liste (devis reçu par email, SIREN saisi), le formulaire cherche l'affaire ouverte de la société (même SIREN, mêmes étapes, sans dossier) et propose de s'y rattacher, cochée d'office ; « Créer une nouvelle affaire » reste possible pour un autre projet (`findCompanyOpenDeal`, `lib/hubspot-sync.ts`). Si HubSpot ne répond pas, le formulaire le dit et l'affaire est créée comme avant.

On peut aussi coller le lien d'une affaire dans le formulaire : l'id en est tiré. Sans affaire, l'app crée l'entreprise, le contact et l'affaire dans HubSpot (étape « Dossier à monter »), comme pour un dossier soumis en ligne. Un dossier soumis en ligne garde l'id de l'affaire créée.

## L'app fait avancer l'affaire

`syncDealStage` est appelé après chaque action de l'admin sur un dossier, la transmission aux financeurs, le dossier complet et la soumission en ligne.

| Dossier | Étape |
|---|---|
| en préparation, transmis | Dossier à monter |
| lien envoyé (ou portail noté) à un financeur | Dossier envoyé |
| offres montrées au client | Offres transmises |
| accord d'un financeur, contrat | Gagné |
| refusé | Perdu |

Trois règles encadrent ces changements :
- L'app ne fait jamais reculer une affaire.
- Elle ne touche pas une affaire close (Gagné, Perdu, Disqualifié).
- Elle ignore une affaire qui est hors du pipeline « Clients finaux ».

La dernière étape posée est gardée dans `hubspot_stage`. Sans `HUBSPOT_ACCESS_TOKEN` (dev, tests), rien n'est appelé. Une erreur HubSpot est journalisée et ne bloque jamais l'action.

## Hors périmètre

- Synchronisation automatique HubSpot → app.
- Pipeline Partenaires.
- Leads sans affaire.
