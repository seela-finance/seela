import { OS } from '@/lib/status'

// Offres côté client (lot 1) : présentées par le loyer, jamais par le taux ni par le nom du financeur.
// « Offre 1, 2, 3 » par loyer croissant ; l'offre recommandée est choisie par l'équipe dans l'admin.

type RankableOffer = { id: string; monthly_payment: number | string; duration_months: number; status?: string | null }

const isOpen = (o: RankableOffer) => o.status !== OS.refused
const num = (v: number | string | null | undefined) => (v == null || v === '' ? null : Number(v))
const amount = (v: number | string | null | undefined) => num(v) ?? 0

function compare(a: RankableOffer, b: RankableOffer): number {
  return Number(a.monthly_payment) - Number(b.monthly_payment) || a.duration_months - b.duration_months
}

/** Offres numérotées « Offre 1, 2, 3 » par loyer croissant (puis durée), les refusées en dernier. */
export function numberOffers<T extends RankableOffer>(offers: T[]): (T & { number: number })[] {
  return [...offers]
    .sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || compare(a, b))
    .map((o, i) => ({ ...o, number: i + 1 }))
}

/**
 * Offre mise en avant sur « Vos offres » : celle que l'équipe recommande, sinon l'unique offre ouverte,
 * sinon la première par loyer. `recommended` dit si c'est un choix de l'équipe (kicker « Notre recommandation »).
 */
export function featuredOffer<T extends RankableOffer & { recommended?: boolean | null }>(offers: T[]): { offer: T; recommended: boolean } | null {
  const open = offers.filter(isOpen)
  const picked = open.find(o => o.recommended)
  if (picked) return { offer: picked, recommended: true }
  if (open.length === 0) return null
  return { offer: [...open].sort(compare)[0], recommended: false }
}

/** Conditions comparées entre offres. PostgREST renvoie les numeric en texte. */
type ComparableOffer = RankableOffer & {
  frais_dossier?: number | string | null
  first_rent_amount?: number | string | null
}

export type OfferLabel = 'Loyer le plus bas' | 'Durée la plus courte' | 'Sans frais de dossier' | 'Sans premier loyer majoré'

/** Le seul élément qui vérifie `pick` (null si aucun ou plusieurs). */
function onlyOne<T>(items: T[], pick: (o: T) => boolean): T | null {
  const hits = items.filter(pick)
  return hits.length === 1 ? hits[0] : null
}

/**
 * Étiquettes factuelles : au plus une par offre, chacune donnée à une seule offre, et seulement
 * quand au moins deux offres ouvertes se comparent. Un fait partagé par plusieurs offres n'est pas affiché.
 * Ordre de priorité : loyer, durée, frais de dossier, premier loyer majoré.
 * « Réponse instantanée » n'en fait pas partie : c'est un fait propre à chaque offre (`instant_response`).
 */
export function offerLabels<T extends ComparableOffer>(offers: T[]): Map<string, OfferLabel> {
  const labels = new Map<string, OfferLabel>()
  const open = offers.filter(isOpen)
  if (open.length < 2) return labels
  const minRent = Math.min(...open.map(o => Number(o.monthly_payment)))
  const minDuration = Math.min(...open.map(o => Number(o.duration_months)))
  const rules: [OfferLabel, (o: T) => boolean][] = [
    ['Loyer le plus bas', o => Number(o.monthly_payment) === minRent],
    ['Durée la plus courte', o => Number(o.duration_months) === minDuration],
    ['Sans frais de dossier', o => amount(o.frais_dossier) === 0],
    ['Sans premier loyer majoré', o => amount(o.first_rent_amount) === 0],
  ]
  for (const [label, rule] of rules) {
    const winner = onlyOne(open, rule)
    if (winner && !labels.has(winner.id)) labels.set(winner.id, label)
  }
  return labels
}

export const END_OF_CONTRACT = ['option_achat', 'restitution', 'restitution_ou_rachat'] as const
export type EndOfContract = (typeof END_OF_CONTRACT)[number]

const fmtEur = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
const fmtPct = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`

/** Fin de contrat lisible : « Option d'achat à 1 % », avec le montant si le montant financé est connu. */
export function endOfContractLabel(
  offer: { end_of_contract?: string | null; purchase_option_pct?: number | string | null },
  financed?: number | string | null,
  { short = false } = {},
): string | null {
  const pct = num(offer.purchase_option_pct)
  const base = num(financed)
  const value = pct != null && base != null && !short ? ` (${fmtEur(Math.round(base * pct / 100))})` : ''
  switch (offer.end_of_contract) {
    case 'option_achat': return pct != null ? `Option d'achat à ${fmtPct(pct)}${value}` : "Option d'achat"
    case 'restitution': return 'Restitution du matériel'
    case 'restitution_ou_rachat': return pct != null ? `Restitution ou rachat à ${fmtPct(pct)}${value}` : 'Restitution ou rachat'
    default: return null
  }
}

/** Premier loyer : « Identique aux suivants » ou le montant majoré. */
export function firstRentLabel(offer: { first_rent_amount?: number | string | null }): string {
  const first = num(offer.first_rent_amount)
  return first ? `${fmtEur(first)} majoré` : 'Identique aux suivants'
}

/** Total des loyers HT, premier loyer majoré compris. */
export function totalRents(offer: { monthly_payment: number | string; duration_months: number; first_rent_amount?: number | string | null }): number {
  const monthly = Number(offer.monthly_payment)
  const first = num(offer.first_rent_amount)
  return first ? first + monthly * (offer.duration_months - 1) : monthly * offer.duration_months
}

/** Raisons de la recommandation, une par ligne, trois au plus. */
export function recommendationReasons(raw: string | null | undefined): string[] {
  return (raw ?? '').split('\n').map(s => s.replace(/^[-•*\s]+/, '').trim()).filter(Boolean).slice(0, 3)
}

/** Type de financeur tiré du nom public « Financeur A · Banque » → « Banque ». */
export function financeurKind(publicName: string | null | undefined): string {
  const kind = (publicName ?? '').split(' · ')[1]?.trim()
  return kind || 'Établissement financier'
}

/** Taux nominal stocké en pourcentage (ex. 4.85) ; null si inconnu. Admin seulement : le client ne voit jamais de taux. */
export function formatRate(rate: number | null | undefined): string | null {
  if (rate == null) return null
  return `${rate.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`
}

/** Une offre telle que le client la lit (CLIENT_OFFER_COLUMNS). */
export type ClientOffer = {
  id: string
  leaser_name: string
  monthly_payment: number
  duration_months: number
  selected: boolean
  status: string | null
  conditions?: string | null
  client_message?: string | null
  previous_terms?: { monthly_payment?: number | null; duration_months?: number | null } | null
  frais_dossier?: number | null
  depot_garantie?: number | null
  first_rent_amount?: number | null
  end_of_contract?: string | null
  purchase_option_pct?: number | null
  rent_covers?: string | null
  recommended?: boolean | null
  recommendation_reasons?: string | null
  instant_response?: boolean | null
}

/**
 * Colonnes d'une offre lisibles par le client. Le nom du leaser n'en fait pas partie (droits par colonne en base) :
 * `leaser_name` y est le nom public de l'offre, « Financeur A · Banque ». Le taux non plus.
 */
export const CLIENT_OFFER_COLUMNS = 'id, leaser_name:public_name, monthly_payment, duration_months, status, selected, total_cost, notes, confirmed_at, seela_validated_at, leaser_confirmed_at, source, previous_terms, conditions, client_message, periodicite, frais_dossier, depot_garantie, created_at, first_rent_amount, end_of_contract, purchase_option_pct, rent_covers, recommended, recommendation_reasons, instant_response'
