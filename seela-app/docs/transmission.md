# Lot 5 : transmission aux financeurs

Cadrage : https://claude.ai/artifact/DCYmzfDRRC27vdSwdDAoAP. Maquette validée par Louis le 15/12/2026 : https://claude.ai/artifact/3iCj6XTueTEuW2vXnknVRp.

## Principe

**Aucun email ne part vers un financeur** (décision de Louis du 15/12/2026). Pour chaque financeur, la fiche dossier crée un lien de partage et propose un objet et un message. L'équipe l'envoie de sa boîte à son contact, puis clique sur « J'ai envoyé le lien ». Ce clic fait partir les rappels internes.

## Parcours

1. **Accord du client.**
   - Dossier assisté : une case sur la page de son dossier (`ConsentBox`). Le dossier passe « transmis » quand ses pièces sont validées **et** que l'accord est donné (`completeIfReady`).
   - Demande faite seule : la même case au récapitulatif ; la route de soumission refuse sans elle.
   - Demande d'un partenaire : pas d'accord en ligne. La fiche l'indique.
   - Stocké dans `financing_requests.consent_at`, `consent_version` et `consent_by`. Le texte vit dans `lib/transmission-text.ts`.
2. **Financeurs** (fiche dossier, `TransmissionSection`), droit `decide_requests`. Une rangée par financeur (`request_submissions`). Canal : lien de partage, ou portail (saisie manuelle et référence).
3. **Lien** : `/f/<id>.<signature>`.
   - La signature est un HMAC de l'id : rien de secret n'est stocké, et le lien peut être recopié depuis la fiche.
   - Clé : `SHARE_LINK_SECRET` si posée, sinon dérivée de `SUPABASE_SERVICE_ROLE_KEY`. Changer l'une ou l'autre invalide les liens en cours.
   - Valable 30 jours, prolongeable, révocable. Un nouveau lien révoque le précédent ; un refus ferme le lien.
4. **Page du financeur** (`app/f/[token]`), sans compte, `noindex`, sans referrer. Elle montre :
   - la société et la demande ;
   - **Le matériel** (devis, et la facture d'origine, les photos et l'état des inscriptions s'il y en a) ;
   - **La société** : pièces validées, la dernière de chaque nature, une liasse par exercice ; jamais le RIB, ni les pièces d'un autre dossier ;
   - la note de crédit (PDF joint par l'équipe) ;
   - le contact everlease.

   **La lecture d'everlease** (synthèse, points forts, vigilance) n'apparaît que si l'équipe coche la case après l'avoir relue. Le placement et le financeur recommandé ne sortent jamais. Rien sur les autres financeurs consultés.
5. **Suivi** : chaque ouverture et chaque téléchargement est noté (`share_link_events`). Les aperçus des messageries et des antivirus ne comptent pas.
6. **Réponse** notée par l'équipe : accord (puis saisie de l'offre), complément demandé (puis pièce demandée au client), refus (motif interne).
7. **Dossiers à suivre** (`/admin/a-suivre`), par responsable (`owner_id`) :
   - lien pas créé ou pas envoyé ;
   - lien non ouvert après 2 jours ouvrés ;
   - sans réponse après 5 ;
   - lien expiré ;
   - complément demandé ;
   - dossier assisté complet sans financeur ;
   - pièces à valider.

## Changement du parcours existant

« Valider et transmettre » (offre choisie par le client) n'envoie plus d'email au référent du financeur. Le financeur de l'offre apparaît dans « Financeurs », prêt pour son lien. L'email au client part comme avant.

## Pas encore fait

- Tout télécharger en un zip.
- Le financeur qui répond ou demande une pièce depuis sa page.
- Le canal API (GreenLeaze).
- La relance automatique du client qui n'a pas donné son accord.
