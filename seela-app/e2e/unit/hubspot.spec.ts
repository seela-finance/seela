import { test, expect } from '@playwright/test'
import { compact, companyDomain, companyProperties, contactProperties, noteBody, syncSubmission, type HubSpotClient, type SubmissionData } from '../../lib/hubspot'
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
  const c = companyProperties(data(), ORIGIN)
  expect(c).toMatchObject({
    name: 'Boulangerie Dupont', domain: 'boulangerie-dupont.fr', country: 'France', founded_year: '2015', annualrevenue: '900000',
    siren: '123456789', type: 'Client final', type__client_final: 'Direct', everlease_score: '72', everlease_dernier_dossier: 'C-ABCD-1234', everlease_dernier_dossier_montant: '12500.5',
    everlease_dernier_dossier_url: 'https://everlease.fr/admin/dossiers/abcd1234-0000-0000-0000-000000000000',
  })
  expect(c).not.toHaveProperty('everlease_resultat')
  expect(contactProperties(data(), ORIGIN)).toMatchObject({ email: 'jean@boulangerie-dupont.fr', firstname: 'Jean', lastname: 'Dupont', jobtitle: 'Gérant', everlease_user_id: 'u1' })
})

test('toutes les propriétés custom envoyées sont déclarées pour le setup', () => {
  for (const [type, props] of [['companies', companyProperties(data({ partnerName: 'X' }), ORIGIN)], ['contacts', contactProperties(data({ partnerName: 'X' }), ORIGIN)]] as const) {
    const declared = HUBSPOT_CUSTOM_PROPERTIES[type].map(p => p.name)
    for (const key of Object.keys(props).filter(k => k.startsWith('everlease_'))) expect(declared).toContain(key)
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

test('syncSubmission crée entreprise, contact, association et note la première fois', async () => {
  const { client, calls } = fakeHubspot()
  const ids = await syncSubmission(client, data(), ORIGIN, new Date('2026-12-08T10:00:00Z'))
  expect(ids).toEqual({ companyId: 'companies-1', contactId: 'contacts-2' })
  expect(calls.map(c => c.slice(0, 2).join(' '))).toEqual([
    'find companies', 'find companies', 'create companies', 'find contacts', 'create contacts', 'associate contacts-2', 'create notes',
  ])
  const note = calls.at(-1)!
  expect(note[3]).toEqual([{ id: 'contacts-2', typeId: 202 }, { id: 'companies-1', typeId: 190 }])
})

test('syncSubmission met à jour l’existant (SIREN, email) sans doublon', async () => {
  const { client, calls } = fakeHubspot([
    { type: 'companies', property: 'siren', value: '123456789', id: 'co-9' },
    { type: 'contacts', property: 'email', value: 'jean@boulangerie-dupont.fr', id: 'ct-9' },
  ])
  await syncSubmission(client, data(), ORIGIN)
  expect(calls.filter(c => c[0] === 'create').map(c => c[1])).toEqual(['notes'])
  expect(calls.filter(c => c[0] === 'update').map(c => c[2])).toEqual(['co-9', 'ct-9'])
  expect(calls).toContainEqual(['associate', 'ct-9', 'co-9'])
  // Source et statut de l'équipe préservés sur une société existante
  const updated = calls.find(c => c[0] === 'update' && c[1] === 'companies')![3] as Record<string, string>
  expect(updated).not.toHaveProperty('source_prospection')
  expect(updated).not.toHaveProperty('statut')
})

test('nouvelle entreprise : source inbound, statut à traiter ; dossier partenaire = client indirect', async () => {
  const { client, calls } = fakeHubspot()
  await syncSubmission(client, data({ partnerName: 'Fours Pro' }), ORIGIN)
  const created = calls.find(c => c[0] === 'create' && c[1] === 'companies')![2] as Record<string, string>
  expect(created).toMatchObject({ source_prospection: 'inbound', statut: 'À traiter', type: 'Client final', type__client_final: 'Indirect', everlease_partenaire: 'Fours Pro' })
})

test('entreprise sans nom : le domaine sert de nom', async () => {
  const { client, calls } = fakeHubspot()
  await syncSubmission(client, data({ company: { ...data().company, name: null, siren: null } }), ORIGIN)
  const created = calls.find(c => c[0] === 'create' && c[1] === 'companies')!
  expect((created[2] as Record<string, string>).name).toBe('boulangerie-dupont.fr')
})
