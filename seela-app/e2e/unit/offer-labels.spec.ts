import { test, expect } from '@playwright/test'
import { numberOffers, offerLabels } from '../../lib/offers'

type O = { id: string; monthly_payment: number | string; duration_months: number; status?: string; frais_dossier?: number | string | null; first_rent_amount?: number | string | null }
const o = (id: string, monthly_payment: number | string, duration_months: number, extra: Partial<O> = {}): O =>
  ({ id, monthly_payment, duration_months, status: 'indicative', ...extra }) as O
type Typed = { id: string; monthly_payment: number; duration_months: number; status?: string; frais_dossier?: number | string | null; first_rent_amount?: number | string | null }
const list = (xs: O[]) => xs as unknown as Typed[]

test.describe('Étiquettes factuelles des offres', () => {
  test('exemple de la maquette : loyer, durée, frais', () => {
    const labels = offerLabels(list([
      o('1', 1993, 60, { frais_dossier: 250, first_rent_amount: 5979 }),
      o('2', 2386, 48, { frais_dossier: 300 }),
      o('3', 2041, 60, { frais_dossier: 0 }),
    ]))
    expect(Object.fromEntries(labels)).toEqual({ '1': 'Loyer le plus bas', '2': 'Durée la plus courte', '3': 'Sans frais de dossier' })
  })

  test('une offre seule n’a pas d’étiquette', () => {
    expect(offerLabels(list([o('1', 1000, 48)])).size).toBe(0)
    expect(offerLabels(list([o('1', 1000, 48), o('2', 900, 36, { status: 'refused' })])).size).toBe(0)
  })

  test('un fait partagé n’est pas affiché', () => {
    const labels = offerLabels(list([o('1', 1000, 48, { frais_dossier: 0 }), o('2', 1000, 48, { frais_dossier: 0 })]))
    expect(labels.size).toBe(0)
  })

  test('une offre ne porte qu’une étiquette, la plus importante', () => {
    const labels = offerLabels(list([o('1', 900, 36, { frais_dossier: 0 }), o('2', 1000, 48, { frais_dossier: 200 })]))
    expect(Object.fromEntries(labels)).toEqual({ '1': 'Loyer le plus bas' })
  })

  test('les montants texte de PostgREST sont comparés comme des nombres', () => {
    const labels = offerLabels(list([o('1', '1993.00', 60, { frais_dossier: '250' }), o('2', '2386', 48, { frais_dossier: '300', first_rent_amount: null })]))
    expect(Object.fromEntries(labels)).toEqual({ '1': 'Loyer le plus bas', '2': 'Durée la plus courte' })
  })

  test('premier loyer majoré : étiquette quand une seule offre n’en a pas', () => {
    const labels = offerLabels(list([
      o('1', 1000, 48, { frais_dossier: 0, first_rent_amount: 3000 }),
      o('2', 1000, 48, { frais_dossier: 0 }),
    ]))
    expect(Object.fromEntries(labels)).toEqual({ '2': 'Sans premier loyer majoré' })
  })
})

test.describe('Numérotation des offres', () => {
  test('par loyer croissant, refusées en dernier', () => {
    const numbered = numberOffers(list([o('a', 2386, 48), o('r', 500, 36, { status: 'refused' }), o('b', 1993, 60), o('c', 2041, 60)]))
    expect(numbered.map(x => [x.id, x.number])).toEqual([['b', 1], ['c', 2], ['a', 3], ['r', 4]])
  })
})
