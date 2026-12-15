// Lecture des exemples chiffrés des pages secteurs et métiers (« 45 000 € »,
// « 48 mois ») et recalcul du loyer avec les coefficients du simulateur, pour
// que les pages et le simulateur affichent toujours le même chiffre.
import { formatEuros, isSimDuration, simulate, type SimDuration } from '@/lib/simulateur'
import type { SectorExample } from './sectors'

export type ExampleFigures = {
  amount: number
  months: SimDuration
  monthly: number
  /** Loyer formaté à la française, sans symbole : « 1 175 ». */
  monthlyLabel: string
  amountLabel: string
}

export function exampleFigures(ex: SectorExample): ExampleFigures | null {
  const amount = Number(ex.total.replace(/\D/g, ''))
  const months = Number(ex.duration.replace(/\D/g, ''))
  if (!amount || !isSimDuration(months)) return null
  const r = simulate(amount, months)
  if (!r) return null
  return {
    amount,
    months,
    monthly: r.monthly,
    monthlyLabel: formatEuros(r.monthly).replace(/\s/g, ' '),
    amountLabel: formatEuros(amount).replace(/\s/g, ' '),
  }
}
