import { test, expect } from '@playwright/test'
import type { HubSpotClient } from '../../lib/hubspot'
import { leadCompanyCreateProperties, leadCompanyProperties, leadContactProperties, leadForm, leadNoteBody, syncFormLead, LEAD_FORMS, type FormLead } from '../../lib/hubspot-leads'
import { HUBSPOT_CUSTOM_PROPERTIES } from '../../lib/hubspot-properties'

const lead = (patch: Partial<FormLead> = {}): FormLead => ({
  entreprise: 'Restaurant Le Midi', prenom: 'Anna', nom: 'Martin', role: 'Non précisé', email: 'Anna@Le-Midi.fr', telephone: '0600000000',
  devis: 'Non précisé', origine: 'Simulateur location financière · 3 500 € HT · 48 mois · ≈ 94 € HT/mois', channel: 'Google (naturel)',
  ...patch,
})

function fakeHubspot(existing: { type: string; property: string; value: string; id: string }[] = [], statut: Record<string, string> = {}) {
  const calls: unknown[][] = []
  let n = 0
  const client: HubSpotClient = {
    async findOne(type, property, value) {
      calls.push(['find', type, property, value])
      return existing.find(e => e.type === type && e.property === property && e.value === value)?.id ?? null
    },
    async create(type, properties, associations) { calls.push(['create', type, properties, associations]); return `${type}-${++n}` },
    async update(type, id, properties) { calls.push(['update', type, id, properties]) },
    async associate(contactId, companyId) { calls.push(['associate', contactId, companyId]) },
    async read(_type, id): Promise<Record<string, string>> { return statut[id] ? { statut: statut[id] } : {} },
  }
  return { client, calls }
}

test('formulaire d’origine lu dans la provenance', () => {
  expect(leadForm('Simulateur location financière · 6 000 € HT')).toBe('Simulateur')
  expect(leadForm('Rappel par un conseiller')).toBe('Parler à un expert')
  expect(leadForm('Page métier · Boulanger')).toBe('Parler à un expert')
  expect(leadForm('Blog')).toBe('Parler à un expert')
  expect(leadForm(null)).toBe('Parler à un expert')
  expect(leadForm('Fournisseurs et distributeurs · Devis test')).toBe('Fournisseurs et distributeurs')
  expect(leadForm('Financeurs')).toBe('Financeurs')
})

test('les valeurs du formulaire d’origine sont celles de la propriété HubSpot', () => {
  const def = HUBSPOT_CUSTOM_PROPERTIES.companies.find(p => p.name === 'formulaire_origine')
  expect(def?.options).toEqual([...LEAD_FORMS])
  expect(HUBSPOT_CUSTOM_PROPERTIES.companies.some(p => p.name === 'page_formulaire')).toBe(true)
})

test('entreprise créée : source Inbound, à contacter, client final direct, canal d’acquisition', () => {
  expect(leadCompanyCreateProperties(lead())).toEqual({
    name: 'Restaurant Le Midi', domain: 'le-midi.fr', source_prospection: 'inbound', statut: 'À contacter',
    type: 'Client final', type__client_final: 'Direct', canal_acquisition: 'Google (naturel)',
  })
  expect(leadCompanyProperties(lead())).toEqual({ formulaire_origine: 'Simulateur', page_formulaire: lead().origine })
})

test('messagerie : pas de domaine ; partenaires : pas de type client final', () => {
  expect(leadCompanyCreateProperties(lead({ email: 'anna@gmail.com' })).domain).toBeUndefined()
  const distrib = leadCompanyCreateProperties(lead({ origine: 'Fournisseurs et distributeurs' }))
  expect(distrib).toMatchObject({ source_prospection: 'inbound', type: 'Distributeur' })
  expect(distrib.type__client_final).toBeUndefined()
  const funder = leadCompanyCreateProperties(lead({ origine: 'Financeurs' }))
  expect(funder.type).toBeUndefined()
})

test('contact : email normalisé, rôle « Non précisé » ignoré', () => {
  expect(leadContactProperties(lead())).toEqual({ email: 'anna@le-midi.fr', firstname: 'Anna', lastname: 'Martin', phone: '0600000000', company: 'Restaurant Le Midi' })
  expect(leadContactProperties(lead({ role: 'Gérante' })).jobtitle).toBe('Gérante')
})

test('note : provenance et canal, HTML échappé', () => {
  const body = leadNoteBody(lead({ entreprise: 'x', origine: 'Page <secteur> & co' }))
  expect(body).toContain('Formulaire : Parler à un expert')
  expect(body).toContain('Provenance : Page &lt;secteur&gt; &amp; co')
  expect(body).toContain('Canal d’acquisition : Google (naturel)')
  expect(body).not.toContain('Rôle')
})

test('nouveau lead : entreprise et contact créés, associés, note sur les deux', async () => {
  const { client, calls } = fakeHubspot()
  const r = await syncFormLead(client, lead(), new Date('2026-12-17T10:00:00Z'))
  expect(r).toEqual({ companyId: 'companies-1', contactId: 'contacts-2' })
  expect(calls[0]).toEqual(['find', 'companies', 'domain', 'le-midi.fr'])
  expect(calls[1]).toEqual(['find', 'companies', 'name', 'Restaurant Le Midi'])
  expect(calls[2]).toMatchObject(['create', 'companies', { source_prospection: 'inbound', formulaire_origine: 'Simulateur' }])
  expect(calls).toContainEqual(['associate', 'contacts-2', 'companies-1'])
  const note = calls.at(-1)!
  expect(note[1]).toBe('notes')
  expect(note[3]).toEqual([{ id: 'contacts-2', typeId: 202 }, { id: 'companies-1', typeId: 190 }])
})

const known = [
  { type: 'companies', property: 'domain', value: 'le-midi.fr', id: 'C9' },
  { type: 'contacts', property: 'email', value: 'anna@le-midi.fr', id: 'P9' },
]

test('entreprise déjà dans HubSpot (outbound, « Créé ») : repasse à « À contacter », garde sa source', async () => {
  const { client, calls } = fakeHubspot(known, { C9: 'Créé' })
  await syncFormLead(client, lead())
  const update = calls.find(c => c[0] === 'update' && c[1] === 'companies')!
  expect(update).toEqual(['update', 'companies', 'C9', { formulaire_origine: 'Simulateur', page_formulaire: lead().origine, statut: 'À contacter' }])
  expect(calls.some(c => c[0] === 'create' && (c[1] === 'companies' || c[1] === 'contacts'))).toBe(false)
  expect(calls).toContainEqual(['associate', 'P9', 'C9'])
})

test('entreprise avec un RDV planifié : le statut n’est pas défait', async () => {
  const { client, calls } = fakeHubspot(known, { C9: 'RDV planifié' })
  await syncFormLead(client, lead())
  const update = calls.find(c => c[0] === 'update' && c[1] === 'companies')!
  expect(update[3]).not.toHaveProperty('statut')
})
