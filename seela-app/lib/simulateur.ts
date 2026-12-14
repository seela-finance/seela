// Simulateur de location financière (page /simulateur-location-financiere).
//
// Loyer mensuel indicatif = montant HT × coefficient mensuel (% du montant).
// Coefficients : barème du profil A (entreprise établie, décision de Louis du
// 14/12/2026), majoré pour garder une marge de prudence : +5 % jusqu'à
// 12 500 € HT, +4 % jusqu'à 50 000 € HT, +3 % au-delà. Seuls les
// coefficients majorés vivent ici ; le barème d'origine reste hors du code.
// Règles de vérité : un loyer affiché est indicatif, hors assurance et
// services, sous réserve d'acceptation du dossier par le financeur.

export const SIM_DURATIONS = [24, 36, 48, 60] as const
export type SimDuration = (typeof SIM_DURATIONS)[number]

export const SIM_MIN_AMOUNT = 1_000
export const SIM_MAX_AMOUNT = 350_000
export const SIMULATOR_PATH = '/simulateur-location-financiere'

/** Bornes hautes des tranches de montant (€ HT), dans l'ordre. */
const BAND_MAX = [2_500, 5_000, 12_500, 25_000, 37_500, 50_000, 350_000] as const

/** Coefficients mensuels en % du montant HT, par durée puis par tranche. */
const COEFFICIENTS: Record<SimDuration, readonly number[]> = {
  24: [5.03, 4.98, 4.98, 4.92, 4.91, 4.9, 4.83],
  36: [3.44, 3.4, 3.4, 3.36, 3.34, 3.32, 3.27],
  48: [2.7, 2.69, 2.68, 2.63, 2.62, 2.61, 2.56],
  60: [2.24, 2.22, 2.19, 2.15, 2.14, 2.13, 2.08],
}

export function isSimDuration(n: number): n is SimDuration {
  return (SIM_DURATIONS as readonly number[]).includes(n)
}

/** Coefficient mensuel (%) pour un montant et une durée, ou null hors des bornes du simulateur. */
export function simCoefficient(amount: number, months: SimDuration): number | null {
  if (!Number.isFinite(amount) || amount < SIM_MIN_AMOUNT || amount > SIM_MAX_AMOUNT) return null
  const band = BAND_MAX.findIndex((max) => amount <= max)
  return band === -1 ? null : COEFFICIENTS[months][band]
}

export type SimResult = {
  amount: number
  months: SimDuration
  coefficientPct: number
  /** Loyer mensuel HT, arrondi à l'euro. */
  monthly: number
  /** Total des loyers HT sur la durée. */
  total: number
}

export function simulate(amount: number, months: SimDuration): SimResult | null {
  const coefficientPct = simCoefficient(amount, months)
  if (coefficientPct === null) return null
  const monthly = Math.round((amount * coefficientPct) / 100)
  return { amount, months, coefficientPct, monthly, total: monthly * months }
}

/** Les quatre durées pour un même montant (comparatif débloqué après le formulaire). */
export function simulateAllDurations(amount: number): SimResult[] {
  return SIM_DURATIONS.map((d) => simulate(amount, d)).filter((r): r is SimResult => r !== null)
}

/** Montant saisi en texte (« 25 000 », « 25000 € ») vers un nombre ; NaN si illisible. */
export function parseAmount(raw: string): number {
  const digits = raw.replace(/[^\d]/g, '')
  return digits ? Number(digits) : Number.NaN
}

const EUR = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
/** 25000 → « 25 000 » (espaces fines insécables du format français). */
export function formatEuros(n: number): string {
  return EUR.format(Math.round(n))
}
