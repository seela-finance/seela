// Propriétés HubSpot créées pour la synchro des dossiers (sans import : lues aussi par scripts/hubspot-setup.mts).
// Créées sur le portail Everlease le 08/12/2026 (formulaire_origine et page_formulaire le 17/12/2026) ; le script ne sert que pour un autre portail (bac à sable).
// Les autres propriétés écrites (siren, type, type__client_final, source_prospection, statut, partenaire_rattache,
// mode_de_financement_souhaite, duree_de_financement_souhaite) sont celles du portail, structuré par Sumer.

export type HubSpotPropertyDef = { name: string; label: string; type?: 'string' | 'number' | 'enumeration'; options?: string[] }

export const HUBSPOT_CUSTOM_PROPERTIES: Record<'companies' | 'deals', HubSpotPropertyDef[]> = {
  companies: [
    { name: 'forme_juridique', label: 'Forme juridique' },
    { name: 'code_naf', label: 'Code NAF' },
    { name: 'resultat_net_declare', label: 'Résultat net déclaré', type: 'number' },
    { name: 'score_everlease', label: 'Score everlease', type: 'number' },
    { name: 'note_everlease', label: 'Note everlease' },
    { name: 'tranche_ca', label: 'Tranche de CA' },
    { name: 'tranche_effectif', label: 'Tranche d’effectif' },
    { name: 'canal_acquisition', label: 'Canal d’acquisition' },
    { name: 'formulaire_origine', label: 'Formulaire d’origine', type: 'enumeration', options: ['Parler à un expert', 'Simulateur', 'Fournisseurs et distributeurs', 'Financeurs'] },
    { name: 'page_formulaire', label: 'Page du formulaire' },
  ],
  deals: [
    { name: 'reference_dossier_everlease', label: 'Référence dossier everlease' },
    { name: 'lien_dossier_everlease', label: 'Lien dossier everlease' },
    { name: 'periodicite', label: 'Périodicité', type: 'enumeration', options: ['mensuelle', 'trimestrielle', 'annuelle'] },
    { name: 'fournisseur', label: 'Fournisseur' },
    { name: 'document_devis_facture', label: 'Devis / facture' },
  ],
}

export const HUBSPOT_GROUPS = { companies: 'companyinformation', deals: 'dealinformation' } as const
