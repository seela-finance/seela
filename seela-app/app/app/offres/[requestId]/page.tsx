import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import TopActions from '@/components/TopActions'
import { OS, RS, requestDestination, requestStatusInfo } from '@/lib/status'
import CounterOfferActions from './CounterOfferActions'
import {
  CLIENT_OFFER_COLUMNS, type ClientOffer, endOfContractLabel, featuredOffer, firstRentLabel, numberOffers, offerLabels, recommendationReasons,
} from '@/lib/offers'
import { createAdminClient, isServiceRoleConfigured } from '@/lib/supabase/admin'
import { loadActiveLeasers } from '@/lib/matching'
import { equipmentOf } from '@/lib/matching-rules'
import { estimateOptions } from '@/lib/estimates'
import ChooseOfferButton from '@/components/offers/ChooseOfferButton'
import DossierPreparation from '@/components/DossierPreparation'
import { loadAssistedRequest, loadDossierState } from '@/lib/dossier-store'
import { FinanceurType, MiniGauge, OFFER_DISCLAIMER, OfferTags, eur } from '@/components/offers/OfferBits'

type LineItem = {
  description: string | null; selected: boolean; quantity: number | null; unit_price: number | null; total_price: number | null
  category: string | null; equipment_family: string | null; equipment_type: string | null
}

const ArrowIcon = () => (
  <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
    <path d="M3 6.5h7M7 3.5l3 3-3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const Check = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="var(--ok)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 mt-0.5" aria-hidden="true">
    <path d="M3.5 8.5L6.5 11.5 12.5 5" />
  </svg>
)

export default async function OffresDetailPage({ params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth')

  const { data: request } = await supabase
    .from('financing_requests')
    .select(`id, total_amount, duration_months, created_at, status, document_type, assisted_at, company_id, supplier_name, document_number, line_items(description, selected, quantity, unit_price, total_price, category, equipment_family, equipment_type), offers(${CLIENT_OFFER_COLUMNS})`)
    .eq('id', requestId)
    .eq('user_id', user.id)
    .single()

  if (!request) notFound()

  // Dossier préparé par notre équipe (lot 4), encore en préparation : ses pièces à déposer
  if (request.status === RS.draft && request.assisted_at && request.company_id && isServiceRoleConfigured()) {
    const db = createAdminClient()
    const assisted = await loadAssistedRequest(db, requestId)
    if (assisted) {
      const [{ checklist, progress }, { data: owner }, { data: contact }] = await Promise.all([
        loadDossierState(db, assisted),
        assisted.owner_id ? db.from('admins').select('name').eq('user_id', assisted.owner_id).maybeSingle() : Promise.resolve({ data: null }),
        db.from('contacts').select('company_id').eq('user_id', user.id).maybeSingle(),
      ])
      return (
        <DossierPreparation
          requestId={requestId} companyId={request.company_id} assetLabel={assisted.asset_label}
          amount={request.total_amount == null ? null : Number(request.total_amount)} durationMonths={request.duration_months}
          ownerName={(owner as { name?: string } | null)?.name ?? null} checklist={checklist} progress={progress}
          // Compte déjà rattaché à une autre société : il voit le dossier, notre équipe dépose à sa place
          canUpload={(contact as { company_id?: string | null } | null)?.company_id === request.company_id}
          consentAt={assisted.consent_at}
        />
      )
    }
  }

  // Brouillon → flow ; dossier en phase contrat → fiche contrat (pas d'offre à confirmer)
  const section = requestStatusInfo(request.status).section
  if (section === 'draft' || section === 'contrats') redirect(requestDestination(requestId, request.status))

  // « Offre 1, 2, 3 » par loyer croissant ; étiquettes factuelles calculées
  const offers = numberOffers((request.offers ?? []) as ClientOffer[])
  const labels = offerLabels(offers)
  const openOffers = offers.filter(o => o.status !== OS.refused)
  const counterOffer = offers.find(o => o.status === OS.counter_offer)
  // Offre déjà choisie par le client, sinon celle que l'équipe recommande (ou la seule / la moins chère)
  const chosen = offers.find(o => o.selected && o.status !== OS.refused) ?? null
  const pick = chosen ? { offer: chosen, recommended: !!chosen.recommended } : featuredOffer(offers)
  // Une contre-proposition en attente a son propre encart (accepter / refuser) : pas de doublon dessous
  const featured = pick && pick.offer.id !== counterOffer?.id ? pick : null
  const others = offers.filter(o => o.id !== pick?.offer.id && o.id !== counterOffer?.id)
  const canChoose = request.status === RS.offers_available

  const selectedLines: LineItem[] = (request.line_items ?? []).filter((l: LineItem) => l.selected)
  const firstLine = selectedLines[0]
  const assetTitle = firstLine?.description ?? 'vos équipements'
  const extraCount = selectedLines.length - 1

  const ref = `C-${requestId.slice(0, 4).toUpperCase()}-${requestId.slice(4, 8).toUpperCase()}`
  const duration = request.duration_months ?? 36

  // Sans offre encore : loyer estimé d'après les barèmes en base (serveur), jamais de nom de leaser.
  // Pas d'estimation si aucun barème ne couvre le dossier.
  let estimatedMonthly: number | null = null
  if (offers.length === 0 && request.total_amount != null && isServiceRoleConfigured()) {
    try {
      const options = estimateOptions(await loadActiveLeasers(createAdminClient(), user.id), {
        amount: Number(request.total_amount),
        equipment: equipmentOf(selectedLines).mainEquipment,
        financingType: request.document_type === 'facture' ? 'lease_back' : 'leasing',
      })
      estimatedMonthly = options.find(o => o.months === duration)?.monthly ?? null
    } catch (err) {
      console.error('[offres] estimation', err)
    }
  }

  const isWaiting = request.status === RS.submitted || request.status === RS.no_match
  const isNoMatch = request.status === RS.no_match
  const offerCount = openOffers.length

  const title = offers.length === 0
    ? `Votre demande pour ${assetTitle}`
    : `${offerCount > 1 ? 'Vos offres' : 'Votre offre'} pour ${assetTitle}${extraCount > 0 ? ` et ${extraCount} autre${extraCount > 1 ? 's' : ''}` : ''}`

  return (
    <div>
      {/* Breadcrumb */}
      <div className="h-12 flex items-center px-4 sm:px-6 border-b whitespace-nowrap overflow-hidden gap-2" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
        <Link href="/app/offres" className="text-sm transition-colors hover:text-[var(--ink)]" style={{ color: 'var(--ink-3)' }}>
          Offres
        </Link>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M4 2l4 4-4 4" stroke="var(--line-strong)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="ev-mono text-sm font-medium truncate min-w-0" style={{ color: 'var(--ink)' }}>{ref}</span>
        <TopActions />
      </div>

      <div className="px-4 sm:px-8 py-6 sm:py-9 max-w-5xl">
        <p className="ev-kicker mb-2">Dossier {ref}</p>
        <h1 className="ev-display" style={{ fontSize: 'clamp(24px, 3.2vw, 34px)', color: 'var(--ink)', lineHeight: 1.08 }}>{title}</h1>
        <p className="text-sm sm:text-[15px] mt-2 mb-7" style={{ color: 'var(--ink-2)' }}>
          <span className="ev-mono" style={{ color: 'var(--ink)' }}>{eur(request.total_amount)} HT</span> à financer
          {offerCount > 1 && <> · {offerCount} offres reçues</>}
          {offerCount > 0 && <> · relue{offerCount > 1 ? 's' : ''} par notre équipe</>}
        </p>

        {/* Contre-proposition du financeur */}
        {counterOffer && (
          <section className="ev-alert ev-alert--warning mb-7" style={{ padding: 20 }}>
            <p className="text-sm font-semibold" style={{ color: 'var(--warning)' }}>
              Offre {counterOffer.number} : le financeur propose des conditions modifiées
            </p>
            <p className="text-xs mt-0.5 mb-4" style={{ color: 'var(--warning)' }}>
              Examinez les nouveaux termes, puis acceptez-les ou refusez-les.
            </p>
            {counterOffer.client_message && (
              <p className="text-sm mb-4 whitespace-pre-line" style={{ color: 'var(--ink)' }}>{counterOffer.client_message}</p>
            )}
            <div className="grid grid-cols-2 gap-3 mb-5 max-w-sm">
              <div className="ev-card p-3.5">
                <p className="text-xs mb-1" style={{ color: 'var(--ink-3)' }}>Nouveau loyer</p>
                <p className="ev-mono font-semibold text-sm" style={{ color: 'var(--ink)' }}>
                  {eur(counterOffer.monthly_payment)} <span className="font-normal text-xs" style={{ color: 'var(--ink-3)' }}>HT / mois</span>
                </p>
                {counterOffer.previous_terms?.monthly_payment != null && counterOffer.previous_terms.monthly_payment !== counterOffer.monthly_payment && (
                  <p className="ev-mono text-xs line-through mt-0.5" style={{ color: 'var(--ink-3)' }} aria-label="Ancien loyer">
                    {eur(counterOffer.previous_terms.monthly_payment)}
                  </p>
                )}
              </div>
              <div className="ev-card p-3.5">
                <p className="text-xs mb-1" style={{ color: 'var(--ink-3)' }}>Durée proposée</p>
                <p className="ev-mono font-semibold text-sm" style={{ color: 'var(--ink)' }}>{counterOffer.duration_months} mois</p>
                {counterOffer.previous_terms?.duration_months != null && counterOffer.previous_terms.duration_months !== counterOffer.duration_months && (
                  <p className="ev-mono text-xs line-through mt-0.5" style={{ color: 'var(--ink-3)' }}>{counterOffer.previous_terms.duration_months} mois</p>
                )}
              </div>
            </div>
            {counterOffer.conditions && (
              <p className="text-sm mb-4 whitespace-pre-line" style={{ color: 'var(--ink-2)' }}>Conditions : {counterOffer.conditions}</p>
            )}
            <p className="text-xs mb-4" style={{ color: 'var(--ink-3)' }}>{OFFER_DISCLAIMER}</p>
            <CounterOfferActions offerId={counterOffer.id} />
          </section>
        )}

        {isWaiting ? (
          <div className="ev-card flex items-start gap-4 p-6">
            <div className="w-8 h-8 rounded-full border-2 animate-spin shrink-0 mt-0.5" style={{ borderColor: 'var(--line)', borderTopColor: 'var(--accent)' }} />
            <div>
              <p className="text-sm font-medium mb-1" style={{ color: 'var(--ink)' }}>
                {isNoMatch ? 'Notre équipe étudie votre dossier' : 'Recherche en cours'}
              </p>
              <p className="text-sm" style={{ color: 'var(--ink-3)', lineHeight: 1.6 }}>
                {isNoMatch
                  ? 'Aucune offre automatique ne correspond à votre demande : notre équipe étudie votre dossier et recherche une solution adaptée.'
                  : `Notre équipe présente votre ${request.document_type ?? 'dossier'} à des financeurs adaptés.`}
                {' '}Vous serez prévenu dès que les offres sont disponibles.
              </p>
              {estimatedMonthly != null && (
                <p className="text-sm mt-3" style={{ color: 'var(--ink-2)' }}>
                  Loyer estimé : <span className="ev-mono" style={{ color: 'var(--ink)' }}>{eur(estimatedMonthly)} HT / mois</span> sur {duration} mois, exemple illustratif, hors assurance et services.
                </p>
              )}
              <p className="text-xs mt-2" style={{ color: 'var(--ink-3)' }}>Notre équipe vous rappelle sous 24 h ouvrées.</p>
            </div>
          </div>
        ) : !featured && !counterOffer ? (
          <div className="ev-card ev-card--dashed text-center py-12">
            <p className="text-sm" style={{ color: 'var(--ink-3)' }}>Aucune offre disponible pour ce dossier.</p>
          </div>
        ) : (
          <>
            {featured && (
              <>
            {/* L'offre mise en avant, posée sur une scène */}
            <section className="ev-stage flex flex-wrap gap-5 sm:gap-6 items-start" aria-labelledby="featured-offer">
              <FeaturedCard
                offer={featured.offer}
                recommended={featured.recommended}
                chosen={!!chosen}
                label={labels.get(featured.offer.id) ?? null}
                financed={request.total_amount}
                requestId={requestId}
                canChoose={canChoose && featured.offer.status === OS.indicative}
              />
              {featured.recommended && recommendationReasons(featured.offer.recommendation_reasons).length > 0 && (
                <aside className="ev-float p-5 sm:p-6 flex-[0_1_300px] min-w-[240px]">
                  <p className="ev-kicker mb-3">Pourquoi celle-ci</p>
                  <ul className="flex flex-col gap-2.5 text-sm" style={{ color: 'var(--ink)', lineHeight: 1.45 }}>
                    {recommendationReasons(featured.offer.recommendation_reasons).map(r => (
                      <li key={r} className="flex gap-2.5"><Check />{r}</li>
                    ))}
                  </ul>
                  {/* Sur une contre-proposition, le message est déjà dans l'encart du haut */}
                  {featured.offer.client_message && featured.offer.status !== OS.counter_offer && (
                    <p className="text-[13.5px] mt-4 pt-4 border-t whitespace-pre-line" style={{ borderColor: 'var(--line)', color: 'var(--ink-2)', lineHeight: 1.45 }}>
                      <span className="block font-medium mb-1" style={{ color: 'var(--ink)' }}>Le mot de notre équipe</span>
                      {featured.offer.client_message}
                    </p>
                  )}
                </aside>
              )}
            </section>
            <p className="text-xs mt-3 px-1" style={{ color: 'var(--ink-3)' }}>{OFFER_DISCLAIMER}</p>
              </>
            )}

            {/* Les autres offres, en rangées */}
            {others.length > 0 && (
              <section className="mt-11">
                <div className="flex items-center justify-between gap-4 flex-wrap mb-3.5">
                  <h2 className="ev-display" style={{ fontSize: 24, color: 'var(--ink)' }}>Les autres offres</h2>
                  {offerCount > 1 && (
                    <Link href={`/app/offres/${requestId}/comparer`} className="ev-btn ev-btn--ghost ev-btn--sm">
                      Comparer les {offerCount} offres
                    </Link>
                  )}
                </div>
                <div className="ev-card overflow-hidden divide-y divide-[var(--line)]">
                  {others.map(o => (
                    <div key={o.id} className="grid grid-cols-2 sm:grid-cols-[1.3fr_1fr_0.8fr_1.2fr_auto] gap-x-4 gap-y-2 items-center px-5 sm:px-6 py-4">
                      <div className="flex flex-col items-start gap-1.5">
                        <span className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>Offre {o.number}</span>
                        {o.status === OS.refused
                          ? <span className="ev-tag ev-tag--danger">Refusée</span>
                          : <OfferTags instant={o.instant_response} label={labels.get(o.id)} />}
                      </div>
                      <div className="text-right sm:text-left">
                        <span className="ev-rent" style={{ fontSize: 22, letterSpacing: '-0.03em' }}>{eur(o.monthly_payment)}</span>
                        <span className="text-xs" style={{ color: 'var(--ink-3)' }}> HT / mois</span>
                      </div>
                      <span className="ev-mono text-sm" style={{ color: 'var(--ink-2)' }}>{o.duration_months} mois</span>
                      <FinanceurType publicName={o.leaser_name} className="text-[13.5px] justify-end sm:justify-start" />
                      <Link href={`/app/offres/${requestId}/${o.id}`} className="col-span-2 sm:col-span-1 text-sm inline-flex items-center gap-1.5 whitespace-nowrap" style={{ color: 'var(--accent)' }}>
                        Voir le détail <ArrowIcon />
                      </Link>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {/* Votre demande : repliée, les offres passent d'abord */}
        <details className="mt-10 border-t border-b group" style={{ borderColor: 'var(--line)' }}>
          <summary className="flex items-center justify-between gap-4 py-4 cursor-pointer list-none flex-wrap">
            <span className="ev-kicker">Votre demande</span>
            <span className="text-sm" style={{ color: 'var(--ink-2)' }}>
              {selectedLines.length} ligne{selectedLines.length > 1 ? 's' : ''} du {request.document_type ?? 'devis'} · <span className="ev-mono" style={{ color: 'var(--ink)' }}>{eur(request.total_amount)} HT</span>
              {' · '}<span style={{ color: 'var(--accent)' }}><span className="group-open:hidden">Afficher</span><span className="hidden group-open:inline">Masquer</span></span>
            </span>
          </summary>
          <div className="divide-y divide-[var(--line)] border-t" style={{ borderColor: 'var(--line)' }}>
            {selectedLines.map((item, i) => (
              <div key={i} className="flex items-start justify-between gap-4 py-3 text-sm">
                <span style={{ color: 'var(--ink)' }}>
                  {item.description ?? '—'}
                  {item.quantity != null && item.quantity > 1 && <span className="ev-mono" style={{ color: 'var(--ink-3)' }}> ×{item.quantity}</span>}
                </span>
                <span className="ev-mono whitespace-nowrap" style={{ color: 'var(--ink)' }}>{item.total_price != null ? eur(item.total_price) : '—'}</span>
              </div>
            ))}
          </div>
        </details>
      </div>
    </div>
  )
}

function FeaturedCard({ offer, recommended, chosen, label, financed, requestId, canChoose }: {
  offer: ClientOffer & { number: number }
  recommended: boolean
  chosen: boolean
  label: string | null
  financed: number | string | null
  requestId: string
  canChoose: boolean
}) {
  const kicker = chosen ? 'Votre choix' : recommended ? 'Notre recommandation' : `Offre ${offer.number}`
  const end = endOfContractLabel(offer, financed, { short: true })
  return (
    <div id="featured-offer" className="ev-float ev-float--lg p-5 sm:p-7 flex-[1_1_440px] min-w-0">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <span className="inline-flex items-center gap-2 ev-mono text-xs uppercase" style={{ letterSpacing: '0.08em', color: recommended || chosen ? 'var(--accent-ink)' : 'var(--ink-3)' }}>
          {(recommended || chosen) && <MiniGauge size={22} />}
          {kicker}
        </span>
        <OfferTags instant={offer.instant_response} label={label} />
      </div>
      <div className="flex items-baseline gap-2.5 flex-wrap">
        <span className="ev-rent" style={{ fontSize: 'clamp(44px, 6vw, 60px)' }}>{eur(offer.monthly_payment)}</span>
        <span className="text-[15px]" style={{ color: 'var(--ink-3)' }}>HT / mois</span>
      </div>
      <p className="ev-mono text-sm mt-2 mb-5" style={{ color: 'var(--ink-2)' }}>
        {offer.duration_months} loyers mensuels
        {offer.first_rent_amount ? ` · premier loyer ${eur(offer.first_rent_amount)}` : ''}
      </p>
      <dl className="ev-terms">
        {offer.first_rent_amount ? null : <div><dt>Premier loyer</dt><dd>{firstRentLabel(offer)}</dd></div>}
        <div><dt>Frais de dossier</dt><dd className="ev-mono">{offer.frais_dossier ? eur(offer.frais_dossier) : 'Aucun'}</dd></div>
        <div><dt>Dépôt de garantie</dt><dd className="ev-mono">{offer.depot_garantie ? eur(offer.depot_garantie) : 'Aucun'}</dd></div>
        {end && <div><dt>Fin de contrat</dt><dd>{end}</dd></div>}
        <div><dt>Financeur</dt><dd><FinanceurType publicName={offer.leaser_name} /></dd></div>
      </dl>
      <div className="flex flex-wrap items-center gap-3 mt-6">
        {canChoose
          ? <ChooseOfferButton offerId={offer.id} requestId={requestId} />
          : chosen && (
            <Link href={`/app/offres/${requestId}/${offer.id}`} className="ev-btn ev-btn--primary ev-btn--lg">Suivre ma demande</Link>
          )}
        <Link href={`/app/offres/${requestId}/${offer.id}`} className="ev-btn ev-btn--ghost ev-btn--lg">Voir le détail</Link>
      </div>
    </div>
  )
}
