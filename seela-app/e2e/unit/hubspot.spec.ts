import { test, expect } from '@playwright/test'
import { compact, companyDomain, companyProperties, contactProperties, dealProperties, invalidOptionProperties, noteBody, syncSubmission, type HubSpotClient, type SubmissionData } from '../../lib/hubspot'
import { HUBSPOT_CUSTOM_PROPERTIES } from '../../lib/hubspot-properties'

const ORIGIN = 'https://everlease.fr'

const data = (patch: Partial<SubmissionData> = {}): SubmissionData => ({
  request: {
    id: 'abcd1234-0000-0000-0000-000000000000', total_amount: 12500.5, duration_months: 48, periodicite: 'mensuelle', document_type: 'devis',
    supplier_name: 'Fours Martin', document_number: 'D-42', document_date: '2026-12-01', notes: 'Livraison <urgente> & rapide',
  },
  lines: [{ description: 'Four à sole', quantity: 1, total_price: 12500.5 }],
  company: {
    name: 'Boulangerie Dupont', siren: '123456789', domain: null, website: null, legal_form: 'SAS', naf_code: '10.71C', creation_year: 2015,
    address: '1 rue du Pain, 13007 Marseille', country: 'FR', sector: 'Boulangerie', revenue_bracket: '500k – 2M€', age_bracket: '> 5 ans',
    headcount_bracket: '11 – 50', headcount: null, revenue_declared: 900000, result_declared: null, seela_score: 72, seela_score_grade: 'B',
    attribution_channel: 'SEO',
  },
  contact: { email: ' Jean@Boulangerie-Dupont.fr ', first_name: 'Jean', last_name: 'Dupont', phone: '0600000000', job_title: 'Gérant', user_id: 'u1' },
  partnerName: null,
  offerCount: 3,
  ...patch,
})

/** Client HubSpot en mémoire : enregistre les appels, retrouve ce qui a déjà été créé. */
function fakeHubspot(existing: { type: string; property: string; value: string; id: string }[] = []) {
  const calls: unknown[][] = []
  let n = 0
  const client: HubSpotClient = {
    async findOne(type, property, value) {
      calls.push(['find', type, property, value])
      return existing.find(e => e.type === type && e.property === property && e.value === value)?.id ?? null
    },
    async create(type, properties, associations) {
      const id = `${type}-${++n}`
      calls.push(['create', type, properties, associations])
      return id
    },
    async update(type, id, properties) { calls.push(['update', type, id, properties]) },
    async associate(contactId, companyId) { calls.push(['associate', contactId, companyId]) },
  }
  return { client, calls }
}

test('compact retire les valeurs vides pour ne rien écraser dans HubSpot', () => {
  expect(compact({ a: ' x ', b: '', c: null, d: undefined, e: 0, f: NaN })).toEqual({ a: 'x', e: '0' })
})

test('companyDomain : site déclaré, sinon domaine de l’email, jamais une messagerie', () => {
  expect(companyDomain(data())).toBe('boulangerie-dupont.fr')
  expect(companyDomain(data({ company: { ...data().company, website: 'https://www.dupont.fr' } }))).toBe('dupont.fr')
  expect(companyDomain(data({ contact: { ...data().contact, email: 'jean@gmail.com' } }))).toBeNull()
})

test('propriétés de l’entreprise et du contact', () => {
  expect(companyProperties(data())).toMatchObject({
    name: 'Boulangerie Dupont', domain: 'boulangerie-dupont.fr', country: 'France', founded_year: '2015', annualrevenue: '900000',
    siren: '123456789', type: 'Client final', type__client_final: 'Direct', forme_juridique: 'SAS', code_naf: '10.71C',
    tranche_ca: '500k – 2M€', score_everlease: '72', note_everlease: 'B', canal_acquisition: 'SEO',
  })
  expect(companyProperties(data())).not.toHaveProperty('resultat_net_declare')
  expect(contactProperties(data())).toEqual({ email: 'jean@boulangerie-dupont.fr', firstname: 'Jean', lastname: 'Dupont', phone: '0600000000', jobtitle: 'Gérant', company: 'Boulangerie Dupont' })
})

test('propriétés de l’affaire : type, durée de la liste, document, référence', () => {
  expect(dealProperties(data(), ORIGIN)).toEqual({
    dealname: 'Boulangerie Dupont · C-ABCD-1234', amount: '12500.5', mode_de_financement_souhaite: 'Location financière', duree_de_financement_souhaite: '48 mois',
    periodicite: 'mensuelle', fournisseur: 'Fours Martin', document_devis_facture: 'Devis n° D-42 du 2026-12-01',
    reference_dossier_everlease: 'C-ABCD-1234', lien_dossier_everlease: 'https://everlease.fr/admin/dossiers/abcd1234-0000-0000-0000-000000000000',
  })
  const r = data().request
  const leaseBack = dealProperties(data({ request: { ...r, document_type: 'facture', duration_months: 63, document_number: null } }), ORIGIN)
  expect(leaseBack).toMatchObject({ mode_de_financement_souhaite: 'Lease-back', document_devis_facture: 'Facture du 2026-12-01' })
  // 63 mois n'est pas dans la liste du portail : la durée reste dans la note
  expect(leaseBack).not.toHaveProperty('duree_de_financement_souhaite')
  expect(dealProperties(data({ request: { ...r, document_type: null } }), ORIGIN)).not.toHaveProperty('mode_de_financement_souhaite')
})

test('toutes les propriétés custom envoyées sont déclarées pour le setup', () => {
  const portal = ['siren', 'type', 'type__client_final', 'partenaire_rattache', 'mode_de_financement_souhaite', 'duree_de_financement_souhaite']
  const standard = /^(name|domain|address|country|founded_year|numberofemployees|annualrevenue|dealname|amount)$/
  for (const [type, props] of [['companies', companyProperties(data({ partnerName: 'X' }))], ['deals', dealProperties(data(), ORIGIN)]] as const) {
    const declared = HUBSPOT_CUSTOM_PROPERTIES[type].map(p => p.name)
    for (const key of Object.keys(props).filter(k => !standard.test(k) && !portal.includes(k))) expect(declared).toContain(key)
  }
})

test('la note résume le dossier et échappe le texte du client', () => {
  const html = noteBody(data(), ORIGIN)
  expect(html).toContain('Dossier C-ABCD-1234')
  expect(html).toContain('Leasing (devis)')
  expect(html).toContain('48 mois')
  expect(html).toContain('Four à sole')
  expect(html).toContain('Livraison &lt;urgente&gt; &amp; rapide')
  expect(noteBody(data({ request: { ...data().request, document_type: 'facture' } }), ORIGIN)).toContain('Lease-back (facture)')
})

test('syncSubmission crée entreprise, contact, affaire et note la première fois', async () => {
  const { client, calls } = fakeHubspot()
  const ids = await syncSubmission(client, data(), ORIGIN, new Date('2026-12-08T10:00:00Z'))
  expect(ids).toEqual({ companyId: 'companies-1', contactId: 'contacts-2', dealId: 'deals-3' })
  expect(calls.map(c => c.slice(0, 2).join(' '))).toEqual([
    'find companies', 'find companies', 'create companies', 'find contacts', 'create contacts', 'associate contacts-2',
    'find deals', 'create deals', 'create notes',
  ])
  const deal = calls.find(c => c[0] === 'create' && c[1] === 'deals')!
  expect(deal[2]).toMatchObject({ pipeline: 'default', dealstage: '6599801060', reference_dossier_everlease: 'C-ABCD-1234' })
  expect(deal[3]).toEqual([{ id: 'contacts-2', typeId: 3 }, { id: 'companies-1', typeId: 341 }])
  expect(calls.at(-1)![3]).toEqual([{ id: 'contacts-2', typeId: 202 }, { id: 'companies-1', typeId: 190 }, { id: 'deals-3', typeId: 214 }])
})

test('syncSubmission met à jour l’existant (SIREN, email, référence) sans doublon ni recul d’étape', async () => {
  const { client, calls } = fakeHubspot([
    { type: 'companies', property: 'siren', value: '123456789', id: 'co-9' },
    { type: 'contacts', property: 'email', value: 'jean@boulangerie-dupont.fr', id: 'ct-9' },
    { type: 'deals', property: 'reference_dossier_everlease', value: 'C-ABCD-1234', id: 'dl-9' },
  ])
  await syncSubmission(client, data(), ORIGIN)
  expect(calls.filter(c => c[0] === 'create').map(c => c[1])).toEqual(['notes'])
  expect(calls.filter(c => c[0] === 'update').map(c => c[2])).toEqual(['co-9', 'ct-9', 'dl-9'])
  expect(calls).toContainEqual(['associate', 'ct-9', 'co-9'])
  // Source et statut de l'équipe préservés, l'affaire garde son étape
  const updated = calls.find(c => c[0] === 'update' && c[1] === 'companies')![3] as Record<string, string>
  expect(updated).not.toHaveProperty('source_prospection')
  expect(updated).not.toHaveProperty('statut')
  expect(calls.find(c => c[0] === 'update' && c[1] === 'deals')![3]).not.toHaveProperty('dealstage')
})

test('nouvelle entreprise : source inbound, statut à traiter ; dossier partenaire = client indirect', async () => {
  const { client, calls } = fakeHubspot()
  await syncSubmission(client, data({ partnerName: 'Fours Pro' }), ORIGIN)
  const created = calls.find(c => c[0] === 'create' && c[1] === 'companies')![2] as Record<string, string>
  expect(created).toMatchObject({ source_prospection: 'inbound', statut: 'À contacter', type: 'Client final', type__client_final: 'Indirect', partenaire_rattache: 'Fours Pro' })
})

test('entreprise sans nom : le domaine sert de nom', async () => {
  const { client, calls } = fakeHubspot()
  await syncSubmission(client, data({ company: { ...data().company, name: null, siren: null } }), ORIGIN)
  const created = calls.find(c => c[0] === 'create' && c[1] === 'companies')!
  expect((created[2] as Record<string, string>).name).toBe('boulangerie-dupont.fr')
})

test('invalidOptionProperties lit les champs refusés pour une option hors liste', () => {
  const body = JSON.stringify({
    status: 'error',
    message: 'Property values were not valid: ' + JSON.stringify([
      { isValid: false, message: 'À traiter was not one of the allowed options', error: 'INVALID_OPTION', name: 'statut' },
      { isValid: false, message: 'x', error: 'INVALID_INTEGER', name: 'founded_year' },
    ]),
  })
  expect(invalidOptionProperties(400, body)).toEqual(['statut'])
  expect(invalidOptionProperties(401, body)).toEqual([])
  expect(invalidOptionProperties(400, 'pas du json')).toEqual([])
  expect(invalidOptionProperties(400, JSON.stringify({ message: 'autre erreur' }))).toEqual([])
})

test('invalidOptionProperties lit aussi une propriété retirée du portail (prod du 15/12/2026)', () => {
  const body = JSON.stringify({
    status: 'error',
    message: 'Property values were not valid: ' + JSON.stringify([
      { isValid: false, message: 'Property "type_financement" does not exist', error: 'PROPERTY_DOESNT_EXIST', name: 'type_financement' },
    ]),
  })
  expect(invalidOptionProperties(400, body)).toEqual(['type_financement'])
})
