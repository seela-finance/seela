import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import TopActions from '@/components/TopActions'
import SouscrireCard from './SouscrireCard'
import { CLIENT_OFFER_COLUMNS, endOfContractLabel, numberOffers, offerLabels, recommendationReasons, totalRents } from '@/lib/offers'
import { FinanceurType, MiniGauge, OFFER_DISCLAIMER, OfferTags, eur } from '@/components/offers/OfferBits'
import { createAdminClient } from '@/lib/supabase/admin'
import { RS, requestDestination, requestStatusInfo } from '@/lib/status'
import { requestLabel } from '@/lib/request-label'
import { loadAccount } from '@/lib/account'


type OfferRow = {
  id: string
  leaser_name: string
  monthly_payment: number
  duration_months: number
  selected: boolean
  status: string
  total_cost: number | null
  notes: string | null
  conditions?: string | null
  periodicite?: string | null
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

type LeaserRow = {
  delai_reponse_heures: number | null
  depot_garantie: number | null
  frais_dossier: number | null
  penalite_resiliation: string | null
  periodicite: string | null
}

const fmt = (n: number | null) => eur(n)

export default async function OfferDetailPage({
  params,
}: {
  params: Promise<{ requestId: string; offerId: string }>
}) {
  const { requestId, offerId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth')

  // 1. Get request + all its offers
  const { data: request } = await supabase
    .from('financing_requests')
    .select(`id, total_amount, duration_months, created_at, status, document_type, periodicite, supplier_name, document_number, line_items(description, selected, quantity), offers(${CLIENT_OFFER_COLUMNS})`)
    .eq('id', requestId)
    .eq('user_id', user.id)
    .single()

  if (!request) notFound()

  // Brouillon → flow ; dossier en phase contrat → fiche contrat
  const section = requestStatusInfo(request.status).section
  if (section === 'draft' || section === 'contrats') redirect(requestDestination(requestId, request.status))

  // « Offre N » et étiquettes : mêmes règles que la liste (lib/offers.ts)
  const allOffers = numberOffers((request.offers ?? []) as OfferRow[])
  const offer = allOffers.find(o => o.id === offerId)
  if (!offer) notFound()
  const label = offerLabels(allOffers).get(offer.id) ?? null
  const openCount = allOffers.filter(o => o.status !== 'refused').length

  // 2. Conditions du leaser, lues côté serveur (le client n'a aucun accès aux leasers) : seulement
  // ce qui s'affiche, jamais le nom, la description ni le référent. Le dossier appartient au client (requête ci-dessus).
  const { data: leaserData } = await createAdminClient()
    .from('offers')
    .select('leasers(delai_reponse_heures, depot_garantie, frais_dossier, penalite_resiliation, periodicite)')
    .eq('id', offerId)
    .eq('request_id', requestId)
    .maybeSingle()

  const leaser = (leaserData?.leasers ?? null) as unknown as LeaserRow | null

  const company = (await loadAccount(supabase, user.id))?.company ?? null

  const duration = offer.duration_months
  const monthly = Number(offer.monthly_payment)
  const firstRent = offer.first_rent_amount ? Number(offer.first_rent_amount) : null
  const total = totalRents(offer)
  const isRecommended = !!offer.recommended
  const reasons = isRecommended ? recommendationReasons(offer.recommendation_reasons) : []
  const end = endOfContractLabel(offer, request.total_amount)

  const reqRef = requestLabel(request)

  // Advantages from notes field
  const advantages = offer.notes ? offer.notes.split(' · ') : []

  // Conditions : uniquement ce que l'on sait (dossier et fiche leaser), rien d'inventé (#25)
  const isLeaseBack = request.document_type === 'facture'
  // Une offre saisie par l'équipe porte ses propres conditions ; sinon, celles de la fiche du leaser
  const periodicite = offer.periodicite ?? request.periodicite ?? 'mensuelle'
  const depot = offer.depot_garantie ?? leaser?.depot_garantie ?? null
  const frais = offer.frais_dossier ?? leaser?.frais_dossier ?? null
  const contractConditions = [
    {
      label: 'Type de financement',
      value: isLeaseBack
        ? 'Lease-back (refinancement de matériel déjà acheté)'
        : 'Location financière / crédit-bail',
    },
    {
      label: 'Loyers',
      value: firstRent
        ? `${fmt(firstRent)} le premier mois, puis ${duration - 1} × ${fmt(monthly)} HT, ${periodicite}s`
        : `${duration} × ${fmt(monthly)} HT, ${periodicite}s`,
    },
    { label: 'Dépôt de garantie', value: depot ? fmt(depot) : 'Aucun' },
    { label: 'Frais de dossier', value: frais ? fmt(frais) : 'Aucun' },
    ...(end ? [{ label: 'Fin de contrat', value: end }] : []),
    { label: 'Ce que couvre le loyer', value: `${offer.rent_covers ?? 'Matériel seul'}. Assurance et services non inclus.` },
    ...(offer.conditions ? [{ label: 'Conditions particulières', value: offer.conditions }] : []),
    { label: 'Résiliation anticipée', value: leaser?.penalite_resiliation ?? 'Selon le contrat du financeur' },
    { label: 'Total des loyers HT', value: fmt(total) },
  ]

  // Simulation indicative : loyer constant, mois relatifs (pas de date tant que le contrat n'a pas démarré)
  const schedule = Array.from({ length: Math.min(6, duration) }, (_, i) => {
    const loyer = i === 0 && firstRent ? firstRent : monthly
    const tva = Math.round(loyer * 0.2 * 100) / 100
    return { n: i + 1, loyer, tva, total: loyer + tva }
  })

  return (
    <div>
      {/* Breadcrumb */}
      <div className="h-12 flex items-center px-4 sm:px-6 border-b whitespace-nowrap overflow-hidden gap-2" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
        <Link href="/app/offres" className="text-sm transition-colors hover:text-[var(--ink)]" style={{ color: 'var(--ink-3)' }}>Offres</Link>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M4 2l4 4-4 4" stroke="var(--line-strong)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <Link href={`/app/offres/${requestId}`} className="ev-mono text-sm transition-colors hover:text-[var(--ink)]" style={{ color: 'var(--ink-3)' }}>{reqRef}</Link>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M4 2l4 4-4 4" stroke="var(--line-strong)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span className="text-sm font-medium truncate min-w-0" style={{ color: 'var(--ink)' }}>Offre {offer.number}</span>
        <TopActions />
      </div>

      <div className="px-4 sm:px-8 py-6 sm:py-8">
        {/* Back link */}
        <Link
          href={`/app/offres/${requestId}`}
          className="inline-flex items-center gap-1.5 text-sm mb-6 transition-opacity hover:opacity-70"
          style={{ color: 'var(--ink-3)' }}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M9 2L4 7l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {openCount > 1 ? 'Vos offres' : 'Votre offre'}
        </Link>

        <div className="flex flex-col lg:flex-row gap-8 items-stretch lg:items-start">
          {/* LEFT COLUMN */}
          <div className="flex-1 min-w-0">
            {/* En-tête : numéro d'offre, étiquettes, type de financeur (jamais son nom) */}
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="ev-display" style={{ fontSize: 30, color: 'var(--ink)' }}>Offre {offer.number}</h1>
              {isRecommended && (
                <span className="inline-flex items-center gap-2 ev-mono text-xs uppercase" style={{ letterSpacing: '0.08em', color: 'var(--accent-ink)' }}>
                  <MiniGauge size={20} />Notre recommandation
                </span>
              )}
              <OfferTags instant={offer.instant_response} label={label} />
            </div>
            <p className="text-sm mt-2 flex items-center gap-1.5 flex-wrap" style={{ color: 'var(--ink-2)' }}>
              Proposée par <FinanceurType publicName={offer.leaser_name} />
              <span>· {fmt(request.total_amount)} HT à financer</span>
            </p>

            {/* Le loyer d'abord */}
            <div className="ev-card p-5 sm:p-6 mt-6 mb-8 flex flex-wrap items-end gap-x-9 gap-y-5">
              <div>
                <p className="ev-kicker mb-1.5">Loyer mensuel</p>
                <p><span className="ev-rent" style={{ fontSize: 'clamp(38px, 5vw, 46px)' }}>{fmt(monthly)}</span><span className="text-sm" style={{ color: 'var(--ink-3)' }}> HT</span></p>
              </div>
              <div>
                <p className="text-xs mb-1" style={{ color: 'var(--ink-3)' }}>Durée</p>
                <p className="ev-mono text-lg font-medium" style={{ color: 'var(--ink)' }}>{duration} mois</p>
              </div>
              <div>
                <p className="text-xs mb-1" style={{ color: 'var(--ink-3)' }}>Premier loyer</p>
                <p className="ev-mono text-lg font-medium" style={{ color: 'var(--ink)' }}>{firstRent ? fmt(firstRent) : 'Identique'}</p>
              </div>
              {end && (
                <div>
                  <p className="text-xs mb-1" style={{ color: 'var(--ink-3)' }}>Fin de contrat</p>
                  <p className="text-base font-medium" style={{ color: 'var(--ink)' }}>{endOfContractLabel(offer, null, { short: true })}</p>
                </div>
              )}
            </div>

            {reasons.length > 0 && (
              <section className="mb-8">
                <h2 className="ev-kicker mb-3">Pourquoi notre équipe la recommande</h2>
                <ul className="flex flex-col gap-2 text-sm" style={{ color: 'var(--ink)' }}>
                  {reasons.map(r => (
                    <li key={r} className="flex gap-2.5">
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="var(--ok)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 mt-0.5" aria-hidden="true"><path d="M3.5 8.5L6.5 11.5 12.5 5" /></svg>
                      {r}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Avantages */}
            {advantages.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-6">
                {advantages.map(adv => (
                  <span key={adv} className="ev-tag ev-tag--ok">
                    <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                      <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    {adv}
                  </span>
                ))}
              </div>
            )}

            {/* Conditions du contrat */}
            <section className="ev-card overflow-hidden mb-6">
              <div className="px-5 py-4 border-b" style={{ background: '#fff', borderColor: 'var(--line)' }}>
                <h2 className="ev-kicker">
                  Conditions du contrat
                </h2>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full">
                <tbody>
                  {contractConditions.map((row, i) => (
                    <tr
                      key={row.label}
                      className="border-b last:border-0"
                      style={{ borderColor: 'var(--line)', background: i % 2 === 0 ? '#fff' : 'var(--paper)' }}
                    >
                      <td className="px-5 py-3 text-sm w-2/5" style={{ color: 'var(--ink-3)' }}>{row.label}</td>
                      <td className="px-5 py-3 text-sm" style={{ color: 'var(--ink)' }}>{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </section>

            <p className="text-xs -mt-3 mb-6" style={{ color: 'var(--ink-3)' }}>{OFFER_DISCLAIMER}</p>

            {/* Échéancier prévisionnel */}
            <section className="ev-card overflow-hidden">
              <div className="px-5 py-4 border-b flex items-center justify-between" style={{ background: '#fff', borderColor: 'var(--line)' }}>
                <div>
                  <h2 className="ev-kicker">
                    Simulation indicative
                  </h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--ink-3)' }}>
                    6 premières échéances, hors assurance et services · le calendrier réel démarre à la livraison du matériel
                  </p>
                </div>
                <span className="ev-mono text-xs" style={{ color: 'var(--ink-3)' }}>
                  {duration} échéances au total
                </span>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full min-w-[560px]">
                <thead>
                  <tr style={{ background: 'var(--paper)', borderBottom: '1px solid var(--line)' }}>
                    {['Échéance', 'Loyer HT', 'TVA (20 %)', 'Total TTC'].map(h => (
                      <th key={h} className="px-4 py-3 text-left text-xs font-medium" style={{ color: 'var(--ink-3)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {schedule.map((row, i) => (
                    <tr
                      key={row.n}
                      className="border-b last:border-0"
                      style={{ borderColor: 'var(--line)', background: i % 2 === 0 ? '#fff' : 'var(--paper)' }}
                    >
                      <td className="px-4 py-3 text-sm" style={{ color: 'var(--ink-3)' }}>Mois {row.n}</td>
                      <td className="ev-mono px-4 py-3 text-sm" style={{ color: 'var(--ink)' }}>{fmt(row.loyer)}</td>
                      <td className="ev-mono px-4 py-3 text-sm" style={{ color: 'var(--ink-3)' }}>{fmt(row.tva)}</td>
                      <td className="ev-mono px-4 py-3 text-sm font-medium" style={{ color: 'var(--ink)' }}>{fmt(row.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN — Souscrire */}
          <div className="w-full lg:w-72 lg:shrink-0">
            <SouscrireCard
              offerId={offerId}
              requestId={requestId}
              initialStatus={offer.status}
              canConfirm={request.status === RS.offers_available}
              companyName={company?.name ?? ''}
              siren={company?.siren ?? ''}
              userEmail={user.email ?? ''}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
