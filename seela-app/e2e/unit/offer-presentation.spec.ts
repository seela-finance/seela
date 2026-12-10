import { test, expect } from '@playwright/test'
import { WorkflowError } from '../../lib/admin-workflow'
import type { AdminEvent } from '../../lib/admin-events'
import { parseOfferPresentation, parseOfferTerms, updateOfferPresentation, type PresentationStore } from '../../lib/offer-presentation'
import { parseManualOffer } from '../../lib/admin-offers'

type Row = { id: string; request_id: string; status: string; recommended: boolean; [k: string]: unknown }

function setup(rows: Row[]) {
  const events: AdminEvent[] = []
  const store: PresentationStore = {
    async loadOffer(id) { return rows.find(r => r.id === id) ?? null },
    async clearRecommendation(requestId, except) {
      for (const r of rows) if (r.request_id === requestId && r.id !== except) r.recommended = false
    },
    async updateOffer(id, values) { Object.assign(rows.find(r => r.id === id)!, values) },
  }
  return { deps: { store, log: async (e: AdminEvent) => { events.push(e) } }, rows, events }
}

const row = (id: string, extra: Partial<Row> = {}): Row => ({ id, request_id: 'req', status: 'indicative', recommended: false, ...extra })

test.describe('Conditions de loyer saisies par l’équipe', () => {
  test('montants à la française, vides à null', () => {
    expect(parseOfferTerms({ firstRentAmount: '5 979,00', endOfContract: 'option_achat', purchaseOptionPct: '1', rentCovers: ' Matériel seul ', instantResponse: 'on' }))
      .toEqual({ firstRentAmount: 5979, endOfContract: 'option_achat', purchaseOptionPct: 1, rentCovers: 'Matériel seul', instantResponse: true })
    expect(parseOfferTerms({})).toEqual({ firstRentAmount: null, endOfContract: null, purchaseOptionPct: null, rentCovers: null, instantResponse: false })
  })

  test('valeurs incohérentes refusées', () => {
    expect(() => parseOfferTerms({ firstRentAmount: '0' })).toThrow(/Premier loyer/)
    expect(() => parseOfferTerms({ purchaseOptionPct: '120' })).toThrow(/Option/)
    expect(() => parseOfferTerms({ endOfContract: 'restitution', purchaseOptionPct: '2' })).toThrow(WorkflowError)
    expect(parseOfferTerms({ endOfContract: 'autre' }).endOfContract).toBeNull()
  })

  test('une offre manuelle porte ses conditions de loyer', () => {
    const input = parseManualOffer({ leaserName: 'X', monthlyPayment: '1000', durationMonths: '48', firstRentAmount: '3000', instantResponse: 'on' })
    expect(input.terms).toMatchObject({ firstRentAmount: 3000, instantResponse: true })
  })
})

test.describe('Recommandation de l’équipe', () => {
  test('une raison est obligatoire pour recommander', () => {
    expect(() => parseOfferPresentation({ recommended: 'on', recommendationReasons: '  ' })).toThrow(/raison/)
    expect(parseOfferPresentation({ recommendationReasons: 'ignorée' }).recommendationReasons).toBeNull()
  })

  test('recommander une offre retire la recommandation des autres offres du dossier', async () => {
    const { deps, rows, events } = setup([row('a', { recommended: true }), row('b'), row('x', { request_id: 'autre', recommended: true })])
    await updateOfferPresentation(deps, 'b', parseOfferPresentation({ recommended: 'on', recommendationReasons: 'Loyer le plus bas\nSans dépôt', instantResponse: 'on' }))
    expect(rows.map(r => [r.id, r.recommended])).toEqual([['a', false], ['b', true], ['x', true]])
    expect(rows[1]).toMatchObject({ instant_response: true, recommendation_reasons: 'Loyer le plus bas\nSans dépôt' })
    expect(events.map(e => e.action)).toEqual(['Offre recommandée au client'])
  })

  test('une offre refusée ne peut pas être recommandée ; une offre inconnue est signalée', async () => {
    const { deps, rows } = setup([row('a', { status: 'refused' })])
    await expect(updateOfferPresentation(deps, 'a', parseOfferPresentation({ recommended: 'on', recommendationReasons: 'x' }))).rejects.toBeInstanceOf(WorkflowError)
    expect(rows[0].recommended).toBe(false)
    await expect(updateOfferPresentation(deps, 'zz', parseOfferPresentation({}))).rejects.toThrow(/introuvable/)
  })
})
