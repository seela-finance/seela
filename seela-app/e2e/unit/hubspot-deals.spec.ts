import { test, expect } from '@playwright/test'
import { applyDealStage, dealPrefill, dealUrl, mergeFinanceurs, nextStage, parseDealId, STAGE, targetStage, type DealClient } from '../../lib/hubspot-deals'
import { DossierInputError, parseAssistedInput } from '../../lib/dossier'

test('id d’une affaire : nombre, lien d’enregistrement, lien court ; rien d’autre', () => {
  expect(parseDealId('555566532807')).toBe('555566532807')
  expect(parseDealId('https://app.hubspot.com/contacts/149850841/record/0-3/555566532807')).toBe('555566532807')
  expect(parseDealId('https://app-eu1.hubspot.com/contacts/149850841/record/0-3/555566532807/view/1')).toBe('555566532807')
  expect(parseDealId('https://app.hubspot.com/contacts/149850841/deal/552651469022')).toBe('552651469022')
  // Une entreprise ou un contact n'est pas une affaire
  expect(parseDealId('https://app.hubspot.com/contacts/149850841/record/0-2/123456')).toBeNull()
  expect(parseDealId('https://evil.example/record/0-3/555566532807')).toBeNull()
  expect(parseDealId('http://app.hubspot.com/contacts/1/record/0-3/555566532807')).toBeNull()
  expect(parseDealId('')).toBeNull()
  expect(parseDealId(null)).toBeNull()
  expect(dealUrl('42')).toMatch(/^https:\/\/app\.hubspot\.com\/contacts\/\d+\/record\/0-3\/42$/)
})

test('étape visée selon le dossier', () => {
  const s = (status: string, sent = false, accepted = false) => targetStage({ status, sent, accepted })
  expect(s('draft')).toBe('a_monter')
  expect(s('submitted')).toBe('a_monter')
  expect(s('submitted', true)).toBe('envoye')
  expect(s('no_match', true)).toBe('envoye')
  expect(s('offers_available')).toBe('offres')
  expect(s('seela_validated', true)).toBe('offres')
  expect(s('seela_validated', true, true)).toBe('gagne')
  expect(s('leaser_confirmed')).toBe('gagne')
  expect(s('active')).toBe('gagne')
  expect(s('refused', true, true)).toBe('perdu')
})

test('l’affaire avance, ne recule jamais, et une affaire close n’est plus touchée', () => {
  expect(nextStage(STAGE.rdv, 'a_monter')).toBe('a_monter')
  expect(nextStage(STAGE.a_monter, 'a_monter')).toBeNull()
  expect(nextStage(STAGE.offres, 'envoye')).toBeNull()
  expect(nextStage(STAGE.envoye, 'gagne')).toBe('gagne')
  expect(nextStage(STAGE.envoye, 'perdu')).toBe('perdu')
  expect(nextStage(STAGE.gagne, 'perdu')).toBeNull()
  expect(nextStage(STAGE.perdu, 'gagne')).toBeNull()
  expect(nextStage(STAGE.disqualifie, 'a_monter')).toBeNull()
  expect(nextStage(null, 'a_monter')).toBe('a_monter')
  expect(nextStage('etape-inconnue', 'envoye')).toBe('envoye')
})

function fakeDeal(stage: string | null, pipeline = 'default', financeurs: string | null = null) {
  const writes: { id: string; stage: string }[] = []
  const updates: { id: string; properties: Record<string, string> }[] = []
  const hs: DealClient = {
    getDeal: async id => (id === 'gone' ? null : { stage, pipeline, financeurs }),
    update: async (id, properties) => {
      updates.push({ id, properties })
      if (properties.dealstage) writes.push({ id, stage: properties.dealstage })
    },
  }
  return { hs, writes, updates }
}

test('pose de l’étape : seulement si elle avance, seulement dans le pipeline clients finaux', async () => {
  const sent = { status: 'submitted', sent: true, accepted: false }
  const a = fakeDeal(STAGE.a_monter)
  expect(await applyDealStage(a.hs, 'd1', sent)).toBe('envoye')
  expect(a.writes).toEqual([{ id: 'd1', stage: STAGE.envoye }])

  const b = fakeDeal(STAGE.offres)
  expect(await applyDealStage(b.hs, 'd1', sent)).toBeNull()
  expect(b.writes).toHaveLength(0)

  const partner = fakeDeal(STAGE.a_monter, '4451514594')
  expect(await applyDealStage(partner.hs, 'd1', sent)).toBeNull()
  expect(partner.writes).toHaveLength(0)

  const gone = fakeDeal(STAGE.a_monter)
  expect(await applyDealStage(gone.hs, 'gone', sent)).toBeNull()
})

test('« Financeurs sollicités » : complétée sans doublon, posée avec « Dossier envoyé » (exigée par HubSpot)', async () => {
  expect(mergeFinanceurs(null, ['Leasecom'])).toBe('Leasecom')
  expect(mergeFinanceurs('Corhofi', ['Leasecom', 'corhofi'])).toBe('Corhofi, Leasecom')
  expect(mergeFinanceurs('Leasecom; Grenke', ['grenke', 'Leasecom'])).toBeNull()
  expect(mergeFinanceurs('', [])).toBeNull()

  const sent = { status: 'draft', sent: true, accepted: false, leasers: ['Leasecom'] }
  const a = fakeDeal(STAGE.a_monter)
  expect(await applyDealStage(a.hs, 'd1', sent)).toBe('envoye')
  expect(a.updates).toEqual([{ id: 'd1', properties: { financeurs_sollicites: 'Leasecom', dealstage: STAGE.envoye } }])

  // Deuxième financeur, l'étape ne bouge plus : la liste est complétée, la saisie manuelle gardée
  const b = fakeDeal(STAGE.envoye, 'default', 'Corhofi (mail)')
  expect(await applyDealStage(b.hs, 'd1', { ...sent, leasers: ['Leasecom', 'Grenke'] })).toBeNull()
  expect(b.updates).toEqual([{ id: 'd1', properties: { financeurs_sollicites: 'Corhofi (mail), Leasecom, Grenke' } }])

  // Rien de neuf : aucune écriture ; affaire close : jamais touchée
  const c = fakeDeal(STAGE.envoye, 'default', 'Leasecom')
  expect(await applyDealStage(c.hs, 'd1', sent)).toBeNull()
  expect(c.updates).toHaveLength(0)
  const closed = fakeDeal(STAGE.perdu)
  expect(await applyDealStage(closed.hs, 'd1', sent)).toBeNull()
  expect(closed.updates).toHaveLength(0)
})

test('pré-remplissage : société, contact, montant, durée, matériel tiré du nom', () => {
  const p = dealPrefill(
    { id: '549111887047', properties: { dealname: 'CEC Railway · 3 devis matériel', amount: '17585.04', dealstage: STAGE.envoye, duree_de_financement_souhaite: '60 mois' } },
    { id: 'c1', properties: { name: 'CEC Railway', siren: '812 345 678' } },
    { id: 'k1', properties: { firstname: 'Jean', lastname: 'Martin', email: 'Jean.Martin@CEC.fr' } },
  )
  expect(p).toEqual({
    dealId: '549111887047', dealName: 'CEC Railway · 3 devis matériel', stage: STAGE.envoye, siren: '812345678',
    companyName: 'CEC Railway', contactName: 'Jean Martin', email: 'jean.martin@cec.fr', amount: 17585.04, durationMonths: 60,
    assetLabel: '3 devis matériel',
  })
  // Rien d'associé, nom sans matériel, référence de dossier, valeurs invalides : champs vides
  const bare = dealPrefill({ id: '1', properties: { dealname: 'MOUNA YANNI · C-1FCA-4746', amount: '0', duree_de_financement_souhaite: '6 mois' } }, null, null)
  expect(bare).toMatchObject({ siren: null, companyName: null, contactName: null, email: null, amount: null, durationMonths: null, assetLabel: null })
  expect(dealPrefill({ id: '2', properties: { dealname: 'Beer’s Corner' } }, { id: 'c', properties: { siren: '12' } }, null)).toMatchObject({ assetLabel: null, siren: null })
})

function form(values: Record<string, string>) {
  const f = new FormData()
  for (const [k, v] of Object.entries({ siren: '812345678', email: 'jean@cec.fr', assetLabel: 'Outillage', amount: '17 585', durationMonths: '60', ...values })) f.set(k, v)
  return f
}

test('nouveau dossier : l’affaire importée ou collée donne son id et son lien', () => {
  expect(parseAssistedInput(form({ hubspotDealId: '549111887047' }), [])).toMatchObject({
    hubspotDealId: '549111887047', hubspotDealUrl: dealUrl('549111887047'),
  })
  expect(parseAssistedInput(form({ hubspotDealUrl: 'https://app.hubspot.com/contacts/149850841/record/0-3/552651469022' }), [])).toMatchObject({
    hubspotDealId: '552651469022',
  })
  // Un lien HubSpot qui n'est pas une affaire reste un lien, sans id
  expect(parseAssistedInput(form({ hubspotDealUrl: 'https://app.hubspot.com/contacts/149850841/record/0-2/1234' }), [])).toMatchObject({
    hubspotDealId: null, hubspotDealUrl: 'https://app.hubspot.com/contacts/149850841/record/0-2/1234',
  })
  expect(parseAssistedInput(form({}), [])).toMatchObject({ hubspotDealId: null, hubspotDealUrl: null })
  expect(() => parseAssistedInput(form({ hubspotDealUrl: 'https://evil.example/x' }), [])).toThrow(DossierInputError)
})
