import { test, expect } from '@playwright/test'
import {
  endOfContractLabel, featuredOffer, financeurKind, firstRentLabel, formatRate, recommendationReasons, totalRents,
} from '../../lib/offers'

const offer = (id: string, monthly_payment: number, duration_months = 36, status = 'indicative', recommended = false) =>
  ({ id, monthly_payment, duration_months, status, recommended })

test.describe('Offre mise en avant', () => {
  test('celle que l’équipe recommande, même si ce n’est pas la moins chère', () => {
    expect(featuredOffer([offer('a', 290), offer('b', 320, 36, 'indicative', true)])).toEqual({ offer: expect.objectContaining({ id: 'b' }), recommended: true })
  })

  test('sans recommandation : le loyer le plus bas, sans le kicker de l’équipe', () => {
    expect(featuredOffer([offer('a', 320), offer('b', 290)])).toEqual({ offer: expect.objectContaining({ id: 'b' }), recommended: false })
  })

  test('une offre refusée n’est jamais mise en avant', () => {
    expect(featuredOffer([offer('a', 100, 36, 'refused', true), offer('b', 300)])?.offer.id).toBe('b')
    expect(featuredOffer([offer('a', 300, 36, 'refused')])).toBeNull()
    expect(featuredOffer([])).toBeNull()
  })
})

test.describe('Conditions affichées', () => {
  test('fin de contrat, avec le montant si le financement est connu', () => {
    expect(endOfContractLabel({ end_of_contract: 'option_achat', purchase_option_pct: '1' }, 96500)).toMatch(/^Option d'achat à 1 % \(965\s€\)$/)
    expect(endOfContractLabel({ end_of_contract: 'option_achat', purchase_option_pct: 1 }, 96500, { short: true })).toBe("Option d'achat à 1 %")
    expect(endOfContractLabel({ end_of_contract: 'restitution' })).toBe('Restitution du matériel')
    expect(endOfContractLabel({ end_of_contract: 'restitution_ou_rachat', purchase_option_pct: 3 })).toBe('Restitution ou rachat à 3 %')
    expect(endOfContractLabel({ end_of_contract: null })).toBeNull()
  })

  test('premier loyer et total des loyers', () => {
    expect(firstRentLabel({ first_rent_amount: null })).toBe('Identique aux suivants')
    expect(firstRentLabel({ first_rent_amount: '5979' })).toMatch(/^5\s979\s€ majoré$/)
    expect(totalRents({ monthly_payment: 1993, duration_months: 60, first_rent_amount: 5979 })).toBe(5979 + 59 * 1993)
    expect(totalRents({ monthly_payment: '2386', duration_months: 48 })).toBe(2386 * 48)
  })

  test('raisons de la recommandation : une par ligne, trois au plus', () => {
    expect(recommendationReasons('- Loyer le plus bas\n\n• Sans dépôt\nRéponse immédiate\nEn trop')).toEqual(['Loyer le plus bas', 'Sans dépôt', 'Réponse immédiate'])
    expect(recommendationReasons(null)).toEqual([])
  })

  test('type de financeur, jamais son nom', () => {
    expect(financeurKind('Financeur A · Banque')).toBe('Banque')
    expect(financeurKind('Financeur B')).toBe('Établissement financier')
  })

  test('taux (admin seulement) formaté, jamais de valeur par défaut', () => {
    expect(formatRate(4.85)).toBe('4,85 %')
    expect(formatRate(null)).toBeNull()
  })
})
