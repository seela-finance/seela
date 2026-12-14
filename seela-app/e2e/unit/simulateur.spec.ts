import { test, expect } from '@playwright/test'
import { SIM_DURATIONS, parseAmount, simCoefficient, simulate, simulateAllDurations } from '../../lib/simulateur'

test.describe('simulateur de location financière', () => {
  test('calcule le loyer : montant × coefficient, arrondi à l’euro', () => {
    expect(simulate(25_000, 48)).toEqual({ amount: 25_000, months: 48, coefficientPct: 2.63, monthly: 658, total: 658 * 48 })
    expect(simulate(40_000, 36)?.monthly).toBe(1328)
    expect(simulate(10_000, 60)?.monthly).toBe(219)
  })

  test('les bornes de tranche appartiennent à la tranche basse', () => {
    expect(simCoefficient(12_500, 36)).toBe(3.4)
    expect(simCoefficient(12_501, 36)).toBe(3.36)
    expect(simCoefficient(50_000, 48)).toBe(2.61)
    expect(simCoefficient(50_001, 48)).toBe(2.56)
  })

  test('hors des bornes, pas de loyer', () => {
    expect(simulate(999, 36)).toBeNull()
    expect(simulate(350_001, 36)).toBeNull()
    expect(simulate(Number.NaN, 36)).toBeNull()
    expect(simulateAllDurations(500_000)).toEqual([])
  })

  test('le loyer baisse quand la durée s’allonge et le coefficient quand le montant monte', () => {
    for (const amount of [2_000, 8_000, 20_000, 45_000, 200_000]) {
      const rows = simulateAllDurations(amount)
      expect(rows.map((r) => r.months)).toEqual([...SIM_DURATIONS])
      for (let i = 1; i < rows.length; i++) expect(rows[i].monthly).toBeLessThan(rows[i - 1].monthly)
    }
    for (const d of SIM_DURATIONS) {
      const coefs = [2_000, 4_000, 10_000, 20_000, 30_000, 45_000, 100_000].map((a) => simCoefficient(a, d)!)
      for (let i = 1; i < coefs.length; i++) expect(coefs[i]).toBeLessThanOrEqual(coefs[i - 1])
    }
  })

  test('lit un montant saisi à la française', () => {
    expect(parseAmount('25 000')).toBe(25_000)
    expect(parseAmount('25 000 €')).toBe(25_000)
    expect(parseAmount('')).toBeNaN()
  })
})
