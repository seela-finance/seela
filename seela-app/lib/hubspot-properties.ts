// Propriétés HubSpot propres à everlease (sans import : lues aussi par scripts/hubspot-setup.mts).
/**
 * Propriétés propres à everlease, créées par `scripts/hubspot-setup.mts` dans les groupes par défaut.
 * Le portail a déjà ses propriétés maison, réutilisées telles quelles (voir lib/hubspot.ts) :
 * `siren`, `type`, `type__client_final`, `source_prospection`, `statut`.
 */
export const HUBSPOT_GROUPS = { companies: 'companyinformation', contacts: 'contactinformation' } as const
export const HUBSPOT_CUSTOM_PROPERTIES: Record<'companies' | 'contacts', { name: string; label: string; type?: 'string' | 'number' }[]> = {
  companies: [
    { name: 'everlease_forme_juridique', label: 'Forme juridique' },
    { name: 'everlease_code_naf', label: 'Code NAF' },
    { name: 'everlease_secteur', label: 'Secteur (everlease)' },
    { name: 'everlease_tranche_ca', label: 'Tranche de chiffre d’affaires' },
    { name: 'everlease_anciennete', label: 'Ancienneté' },
    { name: 'everlease_tranche_effectif', label: 'Tranche d’effectif' },
    { name: 'everlease_resultat', label: 'Résultat déclaré (€)', type: 'number' },
    { name: 'everlease_score', label: 'Score everlease', type: 'number' },
    { name: 'everlease_score_grade', label: 'Note everlease' },
    { name: 'everlease_canal', label: 'Canal d’acquisition' },
    { name: 'everlease_dernier_dossier', label: 'Dernier dossier (référence)' },
    { name: 'everlease_dernier_dossier_montant', label: 'Dernier dossier : montant HT (€)', type: 'number' },
    { name: 'everlease_dernier_dossier_url', label: 'Dernier dossier : fiche admin' },
    { name: 'everlease_partenaire', label: 'Apporté par (partenaire)' },
  ],
  contacts: [
    { name: 'everlease_user_id', label: 'Identifiant compte everlease' },
    { name: 'everlease_dernier_dossier', label: 'Dernier dossier (référence)' },
    { name: 'everlease_dernier_dossier_url', label: 'Dernier dossier : fiche admin' },
    { name: 'everlease_partenaire', label: 'Apporté par (partenaire)' },
  ],
}
