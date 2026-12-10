import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import TopActions from '@/components/TopActions'
import { OS, RS, requestDestination, requestStatusInfo } from '@/lib/status'
import { CLIENT_OFFER_COLUMNS, type ClientOffer, endOfContractLabel, firstRentLabel, numberOffers, offerLabels } from '@/lib/offers'
import { requestLabel } from '@/lib/request-label'
import ChooseOfferButton from '@/components/offers/ChooseOfferButton'
import { FinanceurType, MiniGauge, OFFER_DISCLAIMER, OfferTags, eur } from '@/components/offers/OfferBits'

/** Comparatif des offres ouvertes d'un dossier, en colonnes (écran 2, après « Vos offres »). */
export default async function CompareOffersPage({ params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth')

  const { data: request } = await supabase
    .from('financing_requests')
    .select(`id, total_amount, status, document_number, created_at, offers(${CLIENT_OFFER_COLUMNS})`)
    .eq('id', requestId)
    .eq('user_id', user.id)
    .single()
  if (!request) notFound()

  const section = requestStatusInfo(request.status).section
  if (section === 'draft' || section === 'contrats') redirect(requestDestination(requestId, request.status))

  const offers = numberOffers(((request.offers ?? []) as ClientOffer[]).filter(o => o.status !== OS.refused))
  // Rien à comparer : retour à la page des offres
  if (offers.length < 2) redirect(`/app/offres/${requestId}`)
  const labels = offerLabels(offers)
  const canChoose = request.status === RS.offers_available
  const width = `${Math.floor(78 / offers.length)}%`

  const rows: { label: string; cell: (o: (typeof offers)[number]) => React.ReactNode }[] = [
    { label: 'Premier loyer', cell: o => firstRentLabel(o) },
    { label: 'Frais de dossier', cell: o => (o.frais_dossier ? <span className="ev-mono">{eur(o.frais_dossier)}</span> : 'Aucun') },
    { label: 'Dépôt de garantie', cell: o => (o.depot_garantie ? <span className="ev-mono">{eur(o.depot_garantie)}</span> : 'Aucun') },
    { label: 'Fin de contrat', cell: o => endOfContractLabel(o, request.total_amount) ?? 'Selon le contrat du financeur' },
    { label: 'Ce que couvre le loyer', cell: o => o.rent_covers ?? 'Matériel seul' },
    { label: 'Financeur', cell: o => <FinanceurType publicName={o.leaser_name} className="text-[13px]" /> },
  ]

  return (
    <div>
      <div className="h-12 flex items-center px-4 sm:px-6 border-b whitespace-nowrap overflow-hidden gap-2" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
        <Link href="/app/offres" className="text-sm hover:text-[var(--ink)]" style={{ color: 'var(--ink-3)' }}>Offres</Link>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M4 2l4 4-4 4" stroke="var(--line-strong)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <Link href={`/app/offres/${requestId}`} className="ev-mono text-sm hover:text-[var(--ink)]" style={{ color: 'var(--ink-3)' }}>{requestLabel(request)}</Link>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M4 2l4 4-4 4" stroke="var(--line-strong)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span className="text-sm font-medium" style={{ color: 'var(--ink)' }}>Comparer</span>
        <TopActions />
      </div>

      <div className="px-4 sm:px-8 py-6 sm:py-9 max-w-6xl">
        <Link href={`/app/offres/${requestId}`} className="inline-flex items-center gap-1.5 text-sm mb-5 hover:opacity-70" style={{ color: 'var(--ink-3)' }}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M9 2L4 7l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Vos offres
        </Link>
        <div className="flex items-baseline justify-between gap-4 flex-wrap mb-4">
          <h1 className="ev-display" style={{ fontSize: 'clamp(24px, 3vw, 30px)', color: 'var(--ink)' }}>Comparer vos {offers.length} offres</h1>
          <p className="text-[13px]" style={{ color: 'var(--ink-3)' }}>Triées par loyer mensuel, du plus bas au plus haut. <span className="ev-mono">{eur(request.total_amount)} HT</span> à financer.</p>
        </div>

        <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
          <table className="w-full min-w-[720px] ev-card" style={{ borderCollapse: 'separate', borderSpacing: 0, overflow: 'clip' }}>
            <thead>
              <tr>
                <th scope="col" style={{ width: '22%' }} className="p-5 border-b border-[var(--line)]"><span className="sr-only">Condition</span></th>
                {offers.map(o => (
                  <th
                    key={o.id}
                    scope="col"
                    style={{ width, background: o.recommended ? '#F4F5FF' : undefined, boxShadow: o.recommended ? 'inset 0 3px 0 var(--accent)' : undefined }}
                    className="p-5 text-left align-top border-b border-[var(--line)] font-normal"
                  >
                    <div className="flex flex-col gap-2.5">
                      {o.recommended && (
                        <span className="inline-flex items-center gap-1.5 ev-mono text-[11px] uppercase" style={{ letterSpacing: '0.08em', color: 'var(--accent-ink)' }}>
                          <MiniGauge size={18} />Notre recommandation
                        </span>
                      )}
                      <span className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>Offre {o.number}</span>
                      <OfferTags instant={o.instant_response} label={labels.get(o.id)} />
                      <p><span className="ev-rent" style={{ fontSize: 30, letterSpacing: '-0.03em' }}>{eur(o.monthly_payment)}</span><span className="text-xs" style={{ color: 'var(--ink-3)' }}> HT / mois</span></p>
                      <p className="ev-mono text-[13px]" style={{ color: 'var(--ink-2)' }}>{o.duration_months} loyers mensuels</p>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.label}>
                  <th scope="row" className="px-5 py-3.5 text-left text-[13px] font-medium align-top border-b border-[var(--line)]" style={{ color: 'var(--ink-3)', background: 'var(--paper)' }}>{row.label}</th>
                  {offers.map(o => (
                    <td key={o.id} className="px-5 py-3.5 text-sm align-top border-b border-[var(--line)]" style={{ color: 'var(--ink)', background: o.recommended ? '#F9F9FF' : undefined }}>{row.cell(o)}</td>
                  ))}
                </tr>
              ))}
              <tr>
                <th scope="row" style={{ background: 'var(--paper)' }}><span className="sr-only">Action</span></th>
                {offers.map(o => (
                  <td key={o.id} className="px-5 py-4 align-top" style={{ background: o.recommended ? '#F9F9FF' : undefined }}>
                    <div className="flex flex-col items-start gap-2.5">
                      {canChoose && o.status === OS.indicative && (
                        <ChooseOfferButton offerId={o.id} requestId={requestId} className={`ev-btn ${o.recommended ? 'ev-btn--primary' : 'ev-btn--ghost'}`} />
                      )}
                      <Link href={`/app/offres/${requestId}/${o.id}`} className="text-[13px]" style={{ color: 'var(--accent)' }}>Voir le détail →</Link>
                    </div>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-xs mt-3" style={{ color: 'var(--ink-3)' }}>{OFFER_DISCLAIMER} Après votre choix, notre équipe vous rappelle sous 24 h ouvrées.</p>
      </div>
    </div>
  )
}
