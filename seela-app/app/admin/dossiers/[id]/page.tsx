import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireAdmin } from '@/lib/admin'
import { can } from '@/lib/admin-roles'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { documentPath, signedDocumentUrl } from '@/lib/documents'
import { OS, RS, canTransitionOffer, canTransitionRequest, offerStatusInfo, requestStatusInfo } from '@/lib/status'
import { formatRate } from '@/lib/offers'
import { requestLabel } from '@/lib/request-label'
import {
  buildTimeline,
  documentPreviewKind,
  isUuid,
  type DetailAdminEvent,
  type DetailOffer,
} from '@/lib/admin-request-detail'
import { canRerunMatching } from '@/lib/admin-workflow'
import { dealUrl } from '@/lib/hubspot-deals'
import HubspotDealButton from '@/components/admin/HubspotDealButton'
import { diagnoseMatching } from '@/lib/matching'
import RequestActions from '@/components/admin/RequestActions'
import { AddOfferForm, CounterOfferForm, OfferPresentationForm } from '@/components/admin/OfferForms'
import { canAddManualOffer, canCounterOffer } from '@/lib/admin-offers'
import RequestOwnerForm from '@/components/admin/RequestOwnerForm'
import { EMAIL_STATUS_INFO, loadEmailLog } from '@/lib/email-log'
import RequestNote from '@/components/admin/RequestNote'
import StartContractForm from '@/components/admin/StartContractForm'
import PiecesSection from '@/components/admin/PiecesSection'
import ContractRequestsCard from '@/components/admin/ContractRequestsCard'
import { OPEN_STATUSES } from '@/lib/contract-requests'
import { loadContractRequests } from '@/lib/contract-requests-store'
import { missingForTransmission, pieceLabels } from '@/lib/pieces'
import { loadCompanyPieces } from '@/lib/pieces-store'
import { AlertBanner, Badge, Breadcrumb, Field, Section, eur, fmtDate, fmtDateTime } from '@/components/admin/ui'
import { fetchRegistry } from '@/lib/company-registry'
import { companyAlert } from '@/lib/admin-company'
import CreditAnalysis from '@/components/admin/CreditAnalysis'
import AssistedSection from '@/components/admin/AssistedSection'
import TransmissionSection from '@/components/admin/TransmissionSection'
import { loadAssistedRequest } from '@/lib/dossier-store'
import { CreditAnalysisError, latestCreditAnalysis } from '@/lib/credit-analyst'

type LineItem = {
  id: string
  description: string | null
  quantity: number | null
  unit_price: number | null
  total_price: number | null
  category: string | null
  selected: boolean | null
}

export default async function AdminRequestDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ devis?: string }> }) {
  const admin = await requireAdmin()
  const { id } = await params
  const { devis: devisStatus } = await searchParams
  if (!isUuid(id)) notFound()

  if (!isServiceRoleConfigured()) {
    return (
      <p className="ev-alert ev-alert--danger m-6">
        {SERVICE_ROLE_MISSING_MESSAGE}
      </p>
    )
  }

  // Service role : lecture du dossier de n'importe quel client, après requireAdmin()
  const db = createAdminClient()
  const [{ data: request }, { data: rawEvents }] = await Promise.all([
    db
      .from('financing_requests')
      .select('*, line_items(*), offers(*), companies(name, siren), contacts(first_name, last_name, email, phone)')
      .eq('id', id)
      .maybeSingle(),
    db
      .from('admin_events')
      .select('id, admin_id, action, note, created_at')
      .eq('request_id', id)
      .order('created_at'),
  ])
  if (!request) notFound()

  // Nom des admins auteurs des actions du journal
  const adminIds = [...new Set((rawEvents ?? []).map(e => e.admin_id as string))]
  const { data: admins } = adminIds.length
    ? await db.from('admins').select('user_id, name').in('user_id', adminIds)
    : { data: [] as { user_id: string; name: string }[] }
  const adminName = new Map((admins ?? []).map(a => [a.user_id, a.name]))
  const events: DetailAdminEvent[] = (rawEvents ?? []).map(e => ({
    id: e.id,
    action: e.action,
    note: e.note,
    created_at: e.created_at,
    adminName: adminName.get(e.admin_id) ?? null,
  }))

  const offers = ((request.offers ?? []) as DetailOffer[]).sort(
    (a, b) => Number(!!b.selected) - Number(!!a.selected) || (a.monthly_payment ?? 0) - (b.monthly_payment ?? 0),
  )
  const lines = (request.line_items ?? []) as LineItem[]
  const selectedTotal = lines.filter(l => l.selected).reduce((s, l) => s + (l.total_price ?? 0), 0)
  const company = request.companies as { name: string | null; siren: string | null } | null
  const contact = request.contacts as { first_name: string | null; last_name: string | null; email: string | null; phone: string | null } | null
  const profile = { company_name: company?.name ?? null, siren: company?.siren ?? null, ...contact }
  const contactName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || null

  // Société cessée au registre : bandeau rouge (même règle que la fiche société)
  const registry = await fetchRegistry(profile?.siren)
  const alert = companyAlert(registry.status === 'ok' ? registry.company : null)

  // Dossier soumis en ligne : le document du client ; dossier préparé par l'équipe : le devis (ou la facture) joint
  let docPath = documentPath(request.document_url, request.user_id)
  let docUrl = await signedDocumentUrl(db, request.document_url, request.user_id, 3600)
  if (!docUrl) {
    const { data: origin } = await db.from('request_pieces').select('id').eq('request_id', request.id).in('kind', ['devis', 'facture_origine']).is('removed_at', null)
    const pieceIds = ((origin ?? []) as { id: string }[]).map(p => p.id)
    const { data: teamDoc } = pieceIds.length
      ? await db.from('company_documents').select('path').in('request_piece_id', pieceIds).is('deleted_at', null).not('path', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle()
      : { data: null }
    const path = (teamDoc as { path: string } | null)?.path ?? null
    if (path) {
      const { data: signed } = await db.storage.from('documents').createSignedUrl(path, 3600)
      if (signed) { docPath = path; docUrl = signed.signedUrl }
    }
  }
  const previewKind = documentPreviewKind(docPath)
  const timeline = buildTimeline(request, offers, events)
  const ref = requestLabel(request)

  // Actions possibles, d'après les statuts et le rôle du membre (mêmes règles que les Server Actions)
  const decide = can(admin.role, 'decide_requests')
  const selected = offers.find(o => o.selected) ?? null
  const canValidate = decide && !!selected && canTransitionOffer(selected.status ?? '', OS.seela_validated, 'admin')
    && canTransitionRequest(request.status, RS.seela_validated, 'admin')
  const awaitingLeaser = decide && !!selected && selected.status === OS.seela_validated && request.status === RS.seela_validated
  const canRefuse = decide && canTransitionRequest(request.status, RS.refused, 'admin')
  const canRerun = decide && canRerunMatching(request.status)
  const canStartContract = decide && request.status === RS.leaser_confirmed
  // Pièces du dossier (lib/pieces.ts) : ce qui manque avant la transmission, et la section de contrôle
  const { data: companyRow } = request.company_id
    ? await db.from('companies').select('creation_year').eq('id', request.company_id).maybeSingle()
    : { data: null }
  const pieceCompany = { creation_year: (companyRow as { creation_year?: number | null } | null)?.creation_year ?? null }
  const missingPieces = request.company_id ? missingForTransmission(pieceCompany, await loadCompanyPieces(db, request.company_id)) : []
  const contractPhase = request.status === RS.leaser_confirmed || request.status === RS.active
  // Dossier créé par l'équipe après l'appel (lot 4) : pièces demandées, invitation et relances
  const assisted = await loadAssistedRequest(db, id)
  const preparing = !!assisted && request.status === RS.draft
  // Demandes du client sur son contrat (docs/contrat-client.md)
  const contractRequests = contractPhase ? await loadContractRequests(db, id) : []
  const openRequests = contractRequests.filter(r => OPEN_STATUSES.some(s => s === r.status)).length
  // Dossier apporté par un distributeur partenaire (parcours distributeur)
  // Source d'acquisition de la société (attribution des leads) : lecture à part, une colonne absente n'empêche pas d'ouvrir la fiche
  const { data: sourceRow } = request.company_id
    ? await db.from('companies').select('attribution_channel').eq('id', request.company_id).maybeSingle()
    : { data: null }
  const acquisition = (sourceRow as { attribution_channel?: string | null } | null)?.attribution_channel ?? null
  const partnerCompanyId = (request as { partner_company_id?: string | null }).partner_company_id ?? null
  const { data: partnerCompany } = partnerCompanyId
    ? await db.from('companies').select('id, name').eq('id', partnerCompanyId).maybeSingle()
    : { data: null }
  const contractStart = (request as { contract_start_date?: string | null }).contract_start_date ?? null
  const canAddOffer = decide && canAddManualOffer(request.status)
  // Responsable du dossier et emails envoyés au client (lot 2)
  const [{ data: teamRows }, emailLog] = await Promise.all([
    db.from('admins').select('user_id, name').order('created_at'),
    loadEmailLog(db, id),
  ])
  const team = ((teamRows ?? []) as { user_id: string; name: string }[]).map(m => ({ id: m.user_id, name: m.name }))
  const ownerId = (request as { owner_id?: string | null }).owner_id ?? null
  const counterTargets = offers
    .filter(o => decide && canCounterOffer(o.status, request.status))
    .map(o => ({ id: o.id, label: `${o.leaser_name ?? 'Offre'} · ${eur(o.monthly_payment, 2)} · ${o.duration_months ?? '—'} mois`, durationMonths: o.duration_months }))
  // Présentation au client : conditions de loyer et recommandation de l'équipe (offres non refusées)
  const presentationTargets = offers
    .filter(o => decide && o.status !== OS.refused)
    .map(o => ({
      id: o.id,
      label: `${o.leaser_name ?? 'Offre'} · ${eur(o.monthly_payment, 2)} · ${o.duration_months ?? '—'} mois`,
      firstRentAmount: o.first_rent_amount ?? null,
      endOfContract: o.end_of_contract ?? null,
      purchaseOptionPct: o.purchase_option_pct ?? null,
      rentCovers: o.rent_covers ?? null,
      recommended: !!o.recommended,
      recommendationReasons: o.recommendation_reasons ?? null,
      instantResponse: !!o.instant_response,
    }))
  const { data: leaserRows } = canAddOffer
    ? await db.from('leasers').select('name').eq('is_active', true).order('name')
    : { data: [] }
  const leaserNames = (leaserRows ?? []).map(l => l.name as string)

  // Dernière analyse crédit (agent analyste) : une panne de lecture n'empêche pas d'ouvrir la fiche
  const credit = await latestCreditAnalysis(db, id)
    .then(record => ({ record, error: null as string | null }))
    .catch(err => {
      console.error('[admin] analyse crédit', err)
      return { record: null, error: err instanceof CreditAnalysisError ? err.message : 'Analyse crédit illisible. Rechargez la page.' }
    })

  // Réponse de chaque leaser avec la grille actuelle : une panne de lecture n'empêche pas d'ouvrir la fiche
  const diagnostic = canRerun ? await diagnoseMatching(db, id).catch(err => { console.error('[admin] diagnostic', err); return null }) : null

  return (
    <div>
      <Breadcrumb items={[{ label: 'Dossiers', href: '/admin' }, { label: ref, mono: true }]} />

      <div className="px-6 py-6 max-w-6xl space-y-4">
        {alert && <AlertBanner>{alert}</AlertBanner>}

        {/* En-tête */}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="ev-display text-xl" style={{ color: 'var(--ink)' }}>
            <Link href={request.company_id ? `/admin/crm/societes/${request.company_id}` : '/admin/crm/societes'} className="underline-offset-4 hover:underline">
              {profile?.company_name?.trim() || 'Société sans nom'}
            </Link>
          </h1>
          <Badge info={requestStatusInfo(request.status)} />
        </div>

        <Section title="Dossier">
          <dl className="px-4 py-4 grid grid-cols-2 md:grid-cols-4 gap-4">
            <Field label="Référence" value={<span className="ev-mono">{ref}</span>} />
            <Field label="SIREN" value={profile?.siren ? <span className="ev-mono">{profile.siren}</span> : null} />
            <Field label="Contact" value={contactName} />
            <Field label="Email / téléphone" value={[profile?.email, profile?.phone].filter(Boolean).join(' · ') || null} />
            <Field label="Montant HT" value={<span className="ev-mono">{eur(request.total_amount)}</span>} />
            <Field label="Durée" value={request.duration_months ? `${request.duration_months} mois` : null} />
            <Field label="Périodicité" value={request.periodicite} />
            <Field label="Document" value={request.document_type ? request.document_type.charAt(0).toUpperCase() + request.document_type.slice(1) : null} />
            <Field label="Créé le" value={fmtDate(request.created_at)} />
            <Field label="Source d’acquisition" value={acquisition} />
            {(request.hubspot_deal_id || request.hubspot_deal_url) ? (
              <Field label="HubSpot" value={<a href={request.hubspot_deal_id ? dealUrl(String(request.hubspot_deal_id)) : String(request.hubspot_deal_url)} target="_blank" rel="noopener noreferrer" className="underline">Ouvrir l’affaire</a>} />
            ) : request.status !== RS.draft || request.assisted_at ? (
              <Field label="HubSpot" value={<HubspotDealButton requestId={String(request.id)} />} />
            ) : null}
            {partnerCompany && (
              <Field label="Apporté par" value={<Link href={`/admin/crm/societes/${partnerCompany.id}`} className="underline">{partnerCompany.name}</Link>} />
            )}
            {contractStart && <Field label="Début du contrat" value={fmtDate(contractStart)} />}
          </dl>
          {request.notes?.trim() && (
            <div className="px-4 pb-4">
              <p className="text-xs" style={{ color: 'var(--ink-3)' }}>Remarques du client</p>
              <p className="mt-0.5 text-sm whitespace-pre-line" style={{ color: 'var(--ink)' }}>{request.notes}</p>
            </div>
          )}
        </Section>

        {/* Analyse crédit : lancée à la soumission, relançable par un membre qui décide des dossiers */}
        {request.status !== RS.draft && (
          <CreditAnalysis requestId={request.id} record={credit.record} canRun={decide} error={credit.error} />
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          {/* Document d'origine */}
          <Section
            title="Document d'origine"
            right={docUrl && (
              <a href={docUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-medium hover:opacity-70" style={{ color: 'var(--ink)' }}>
                Ouvrir / télécharger
              </a>
            )}
          >
            {!docUrl ? (
              <p className="px-4 py-6 text-sm" style={{ color: 'var(--ink-3)' }}>
                {request.document_url ? 'Document introuvable dans le stockage.' : 'Aucun document uploadé.'}
              </p>
            ) : previewKind === 'pdf' ? (
              <iframe src={docUrl} title={`Document ${ref}`} className="w-full" style={{ height: 420, borderRadius: '0 0 var(--radius-lg) var(--radius-lg)' }} />
            ) : previewKind === 'image' ? (
              // Aperçu d'un fichier privé via lien signé : next/image n'apporte rien ici
              // eslint-disable-next-line @next/next/no-img-element
              <img src={docUrl} alt={`Document ${ref}`} className="w-full max-h-[420px] object-contain" style={{ borderRadius: '0 0 var(--radius-lg) var(--radius-lg)' }} />
            ) : (
              <p className="px-4 py-6 text-sm" style={{ color: 'var(--ink-3)' }}>Aperçu indisponible pour ce format.</p>
            )}
          </Section>

          {/* Fournisseur */}
          <Section title="Fournisseur (extrait du document)">
            <dl className="px-4 py-4 grid grid-cols-2 gap-4">
              <Field label="Nom" value={request.supplier_name} />
              <Field label="SIREN" value={request.supplier_siren ? <span className="ev-mono">{request.supplier_siren}</span> : null} />
              <Field label="Adresse" value={request.supplier_address} />
              <Field label="N° de document" value={request.document_number} />
              <Field label="Date du document" value={fmtDate(request.document_date)} />
            </dl>
          </Section>
        </div>

        {/* Lignes */}
        <Section title="Lignes extraites" right={<span className="text-xs" style={{ color: 'var(--ink-3)' }}>Total sélectionné : <span className="ev-mono">{eur(selectedTotal, 2)}</span></span>}>
          {lines.length === 0 ? (
            <p className="px-4 py-6 text-sm" style={{ color: 'var(--ink-3)' }}>Aucune ligne extraite.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--line)' }}>
                    {['Financée', 'Description', 'Catégorie', 'Qté', 'PU HT', 'Total HT'].map(h => (
                      <th key={h} className="ev-kicker px-4 py-2">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lines.map(l => (
                    <tr key={l.id} style={{ borderBottom: '1px solid var(--line)', opacity: l.selected ? 1 : 0.5 }}>
                      <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--ink)' }}>{l.selected ? 'Oui' : 'Non'}</td>
                      <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--ink)' }}>{l.description ?? '—'}</td>
                      <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--ink-3)' }}>{l.category ?? '—'}</td>
                      <td className="ev-mono px-4 py-2.5 text-sm" style={{ color: 'var(--ink)' }}>{l.quantity ?? '—'}</td>
                      <td className="ev-mono px-4 py-2.5 text-sm whitespace-nowrap" style={{ color: 'var(--ink)' }}>{eur(l.unit_price, 2)}</td>
                      <td className="ev-mono px-4 py-2.5 text-sm whitespace-nowrap" style={{ color: 'var(--ink)' }}>{eur(l.total_price, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        {/* Offres */}
        <Section title="Offres">
          {offers.length === 0 ? (
            <p className="px-4 py-6 text-sm" style={{ color: 'var(--ink-3)' }}>
              {request.status === RS.no_match ? 'Aucune offre — matching sans résultat.' : 'Aucune offre.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--line)' }}>
                    {['Leaser', 'Loyer HT', 'Durée', 'Taux', 'Statut', 'Choisie', 'Confirmée client', 'Validée', 'Confirmée leaser'].map(h => (
                      <th key={h} className="ev-kicker px-4 py-2 whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {offers.map(o => (
                    <tr key={o.id} style={{ borderBottom: '1px solid var(--line)' }}>
                      <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--ink)' }}>
                        {o.leaser_name ?? '—'}
                        {o.source === 'manual' && <span className="ev-tag ml-2">Manuelle</span>}
                        {o.recommended && <span className="ev-tag ev-tag--accent ml-2">Recommandée</span>}
                        {o.instant_response && <span className="ev-tag ml-2">Réponse instantanée</span>}
                        {o.notes && <span className="block text-xs" style={{ color: 'var(--ink-3)' }}>{o.notes}</span>}
                        {o.conditions && <span className="block text-xs whitespace-pre-line" style={{ color: 'var(--ink-3)' }}>{o.conditions}</span>}
                      </td>
                      <td className="ev-mono px-4 py-2.5 text-sm whitespace-nowrap" style={{ color: 'var(--ink)' }}>
                        {eur(o.monthly_payment, 2)}
                        {o.previous_terms?.monthly_payment != null && (
                          <span className="block text-xs line-through" style={{ color: 'var(--ink-3)' }}>{eur(o.previous_terms.monthly_payment, 2)}</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-sm whitespace-nowrap" style={{ color: 'var(--ink-3)' }}>{o.duration_months ? `${o.duration_months} mois` : '—'}</td>
                      <td className="ev-mono px-4 py-2.5 text-sm whitespace-nowrap" style={{ color: 'var(--ink-3)' }}>{formatRate(o.rate) ?? '—'}</td>
                      <td className="px-4 py-2.5"><Badge info={offerStatusInfo(o.status)} /></td>
                      <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--ink)' }}>{o.selected ? 'Oui' : '—'}</td>
                      <td className="px-4 py-2.5 text-sm whitespace-nowrap" style={{ color: 'var(--ink-3)' }}>{fmtDate(o.confirmed_at)}</td>
                      <td className="px-4 py-2.5 text-sm whitespace-nowrap" style={{ color: 'var(--ink-3)' }}>{fmtDate(o.seela_validated_at)}</td>
                      <td className="px-4 py-2.5 text-sm whitespace-nowrap" style={{ color: 'var(--ink-3)' }}>{fmtDate(o.leaser_confirmed_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {presentationTargets.length > 0 && <OfferPresentationForm requestId={request.id} offers={presentationTargets} />}
          {canAddOffer && <AddOfferForm requestId={request.id} leaserNames={leaserNames} defaultDuration={request.duration_months ?? 36} />}
          {(counterTargets.length > 0 || request.status === RS.counter_offer) && (
            <CounterOfferForm requestId={request.id} offers={counterTargets} waiting={request.status === RS.counter_offer} />
          )}
        </Section>

        {/* Lot 5 : financeurs consultés, liens de partage envoyés par l'équipe (aucun email automatique) */}
        {decide && (request.status !== RS.draft || request.assisted_at) && request.status !== RS.refused && (
          <TransmissionSection db={db} request={{ id: request.id, status: request.status, consent_at: request.consent_at ?? null, assisted_at: request.assisted_at ?? null }} canEdit={decide} />
        )}

        {/* Réponse de chaque leaser : calculée à l'ouverture de la fiche, pas enregistrée */}
        {canRerun && (
          <Section title="Réponse de chaque leaser" right={<span className="text-xs" style={{ color: 'var(--ink-3)' }}>Selon la grille actuelle</span>}>
            {!diagnostic ? (
              <p className="px-4 py-6 text-sm" style={{ color: 'var(--danger)' }}>Lecture des leasers impossible. Rechargez la page.</p>
            ) : diagnostic.length === 0 ? (
              <p className="px-4 py-6 text-sm" style={{ color: 'var(--ink-3)' }}>Aucun leaser actif.</p>
            ) : (
              <ul>
                {diagnostic.map(d => (
                  <li key={d.name} className="px-4 py-2.5 flex flex-col sm:flex-row sm:gap-4" style={{ borderBottom: '1px solid var(--line)' }}>
                    <span className="text-sm font-medium sm:w-56 sm:shrink-0" style={{ color: 'var(--ink)' }}>{d.name}</span>
                    <span className="text-sm" style={{ color: d.reasons.length ? 'var(--ink-3)' : 'var(--ok)' }}>
                      {d.reasons.length ? d.reasons.join(' · ') : 'Éligible : la relance créerait une offre'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}

        {devisStatus === 'echec' && (
          <p role="alert" className="ev-alert ev-alert--danger">Dossier créé, mais le devis n’a pas pu être envoyé : déposez-le depuis « Pièces demandées ».</p>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          {assisted && request.company_id && <AssistedSection db={db} request={assisted} canEdit={decide} />}

          {/* Historique */}
          <Section title="Historique">
            <ol className="px-4 py-4 space-y-3">
              {timeline.map((t, i) => (
                <li key={i} className="flex gap-3">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--line-strong)' }} />
                  <div className="min-w-0">
                    <p className="text-sm whitespace-pre-line" style={{ color: 'var(--ink)' }}>
                      {t.label}
                      {t.detail && <span style={{ color: 'var(--ink-3)' }}> · {t.detail}</span>}
                    </p>
                    <p className="text-xs" style={{ color: 'var(--ink-3)' }}>
                      {fmtDateTime(t.at)}{t.author ? ` · ${t.author}` : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="px-4 pb-4 text-xs" style={{ color: 'var(--ink-3)' }}>
              Les emails au client sont listés dans « Emails au client » ; la date de soumission n&apos;est pas encore enregistrée.
            </p>
            <RequestNote requestId={request.id} />
          </Section>

          {/* Emails de la plateforme au client et responsable du dossier */}
          <Section title="Emails au client" right={emailLog.length ? <span className="ev-mono text-xs" style={{ color: 'var(--ink-3)' }}>{emailLog.length}</span> : null}>
            <RequestOwnerForm requestId={request.id} ownerId={ownerId} team={team} canEdit={decide} />
            {emailLog.length === 0 ? (
              <p className="px-4 py-4 text-sm" style={{ color: 'var(--ink-3)' }}>Aucun email envoyé au client depuis la mise en place du journal.</p>
            ) : (
              <ul className="divide-y divide-[var(--line)]">
                {emailLog.map(e => (
                  <li key={e.id} className="px-4 py-3 grid gap-x-3 gap-y-1 sm:grid-cols-[1fr_auto] items-start">
                    <div className="min-w-0">
                      <p className="text-sm" style={{ color: 'var(--ink)' }}>{e.subject}</p>
                      <p className="text-xs truncate" style={{ color: 'var(--ink-3)' }}>
                        {fmtDateTime(e.created_at)} · {e.recipient}{e.reply_to ? ` · réponses à ${e.reply_to}` : ''}
                      </p>
                      {e.error && <p className="text-xs mt-0.5" style={{ color: 'var(--danger)' }}>{e.error}</p>}
                    </div>
                    <span className={`ev-tag ${EMAIL_STATUS_INFO[e.status]?.tag ?? ''} justify-self-start sm:justify-self-end`}>{EMAIL_STATUS_INFO[e.status]?.label ?? e.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {/* Pièces : contrôle avant transmission, puis identité et RIB pour le contrat */}
          {contractPhase && (
            <Section title="Demandes du client" right={openRequests ? <span className="ev-tag ev-tag--accent">{openRequests} ouverte{openRequests > 1 ? 's' : ''}</span> : null}>
              <ContractRequestsCard rows={contractRequests} canEdit={can(admin.role, 'add_notes')} />
            </Section>
          )}

          {request.company_id && !preparing && (
            <Section title="Pièces du dossier" right={missingPieces.length ? <span className="ev-tag ev-tag--warning">{missingPieces.length} manquante{missingPieces.length > 1 ? 's' : ''}</span> : <span className="ev-tag ev-tag--ok">Complètes</span>}>
              <PiecesSection db={db} companyId={request.company_id} company={pieceCompany} withContract={contractPhase} canEdit={decide} />
            </Section>
          )}

          {/* Actions : valider et transmettre, réponse du leaser, relance du matching, refus */}
          <Section title="Actions">
            <RequestActions
              requestId={request.id}
              canValidate={canValidate}
              missingPieces={missingPieces.length ? pieceLabels(missingPieces) : undefined}
              awaitingLeaser={awaitingLeaser}
              canRefuse={canRefuse}
              canRerun={canRerun}
              offer={selected ? { id: selected.id, leaserName: selected.leaser_name ?? 'le leaser' } : null}
            />
            {canStartContract && <StartContractForm requestId={request.id} today={new Date().toISOString().slice(0, 10)} />}
          </Section>
        </div>
      </div>
    </div>
  )
}
