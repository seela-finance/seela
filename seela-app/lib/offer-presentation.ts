// Présentation d'une offre au client (lot 1) : conditions de loyer, réponse instantanée et recommandation
// de l'équipe. Logique sans dépendance serveur (deps injectées), testée dans e2e/unit/offer-presentation.spec.ts.
import { OS } from '@/lib/status'
import { END_OF_CONTRACT, type EndOfContract } from '@/lib/offers'
import { WorkflowError } from '@/lib/admin-workflow'
import type { AdminEvent } from '@/lib/admin-events'

export type OfferTermsInput = {
  firstRentAmount: number | null
  endOfContract: EndOfContract | null
  purchaseOptionPct: number | null
  rentCovers: string | null
  instantResponse: boolean
}

export type OfferPresentationInput = OfferTermsInput & {
  recommended: boolean
  recommendationReasons: string | null
}

/** « 1 234,50 », « 1234.5 » ou « 1 234 € » → nombre ; vide → null ; illisible → NaN. */
export function parseAmount(raw: unknown): number | null {
  const s = String(raw ?? '').replace(/[\s  €%]/g, '').replace(',', '.')
  if (!s) return null
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN
}

const text = (raw: unknown, max: number) => {
  const s = String(raw ?? '').trim()
  return s ? s.slice(0, max) : null
}
const checked = (raw: unknown) => raw === 'on' || raw === 'true' || raw === true

/** Champs communs à l'ajout d'une offre et à sa présentation. */
export function parseOfferTerms(form: Record<string, unknown>): OfferTermsInput {
  const first = parseAmount(form.firstRentAmount)
  if (first !== null && (Number.isNaN(first) || first <= 0)) throw new WorkflowError('Premier loyer : montant invalide.')
  const pct = parseAmount(form.purchaseOptionPct)
  if (pct !== null && (Number.isNaN(pct) || pct < 0 || pct > 100)) throw new WorkflowError('Option d’achat : en %, entre 0 et 100.')
  const end = END_OF_CONTRACT.find(e => e === form.endOfContract) ?? null
  if (pct !== null && end === 'restitution') throw new WorkflowError('Une restitution simple n’a pas de prix de rachat.')
  return {
    firstRentAmount: first === null ? null : Math.round(first * 100) / 100,
    endOfContract: end,
    purchaseOptionPct: pct,
    rentCovers: text(form.rentCovers, 160),
    instantResponse: checked(form.instantResponse),
  }
}

export function parseOfferPresentation(form: Record<string, unknown>): OfferPresentationInput {
  const recommended = checked(form.recommended)
  const reasons = text(form.recommendationReasons, 600)
  if (recommended && !reasons) throw new WorkflowError('Donnez au moins une raison de recommander cette offre.')
  return { ...parseOfferTerms(form), recommended, recommendationReasons: recommended ? reasons : null }
}

/** Colonnes `offers` des conditions de loyer. */
export function termsColumns(input: OfferTermsInput) {
  return {
    first_rent_amount: input.firstRentAmount,
    end_of_contract: input.endOfContract,
    purchase_option_pct: input.purchaseOptionPct,
    rent_covers: input.rentCovers,
    instant_response: input.instantResponse,
  }
}

export type PresentationStore = {
  loadOffer(offerId: string): Promise<{ id: string; request_id: string; status: string; recommended?: boolean | null } | null>
  /** Retire la recommandation des autres offres du dossier (une seule par dossier, index unique en base). */
  clearRecommendation(requestId: string, exceptOfferId: string): Promise<void>
  updateOffer(offerId: string, values: Record<string, unknown>): Promise<void>
}

export type PresentationDeps = { store: PresentationStore; log: (event: AdminEvent) => Promise<void> }

/** Met à jour la présentation d'une offre ; aucun email (le client la voit sur son espace). */
export async function updateOfferPresentation(deps: PresentationDeps, offerId: string, input: OfferPresentationInput): Promise<void> {
  const offer = await deps.store.loadOffer(offerId)
  if (!offer) throw new WorkflowError('Offre introuvable.')
  if (input.recommended && offer.status === OS.refused) throw new WorkflowError('On ne recommande pas une offre refusée.')
  if (input.recommended) await deps.store.clearRecommendation(offer.request_id, offer.id)
  await deps.store.updateOffer(offer.id, {
    ...termsColumns(input),
    recommended: input.recommended,
    recommendation_reasons: input.recommendationReasons,
  })
  await deps.log({
    action: input.recommended ? 'Offre recommandée au client' : 'Présentation de l’offre modifiée',
    requestId: offer.request_id,
    before: { recommended: !!offer.recommended },
    after: { offer: offer.id, recommended: input.recommended, ...termsColumns(input) },
    note: input.recommendationReasons,
  })
}
