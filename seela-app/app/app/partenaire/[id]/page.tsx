import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import TopActions from '@/components/TopActions'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadPartnerContext, loadPartnerRequest } from '@/lib/partner-store'
import { contractEndDate, partnerStage, partnerTimeline } from '@/lib/partner-workflow'
import { loadAssistedRequest, loadDossierState } from '@/lib/dossier-store'
import { PIECE_STATUS_LABEL } from '@/lib/pieces'
import { requestLabel } from '@/lib/request-label'
import { OS, RS } from '@/lib/status'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EUR = (n: number | null) =>
  n == null ? '—' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
const DATE = (s: string) => new Date(s).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })
const num = (v: number | string | null | undefined) => (v == null || v === '' ? null : Number(v))

// Ce qu'attend le partenaire à chaque étape : savoir qui a la main, sans le détail interne du circuit
const NEXT: Record<string, string> = {
  analyse: 'Notre équipe vérifie le dossier. Elle invitera votre client dès qu’il manque un élément ou qu’une offre est prête.',
  client: 'Votre client a reçu son lien : il dépose ses pièces et donne son accord. Une relance part automatiquement s’il tarde.',
  offre: 'Une offre attend votre client : il la consulte et la choisit depuis son espace.',
  financeur: 'Le dossier est entre les mains du financeur. Notre équipe vous tient au courant de sa réponse.',
  demarrage: 'Le financeur a donné son accord : le contrat démarre à la livraison du matériel.',
  actif: 'Le contrat est en cours.',
  refuse: 'Le financeur n’a pas retenu ce dossier. Notre équipe peut vous en dire plus.',
}

// Fiche d'un dossier apporté par le partenaire : avancement, besoin, loyer et pièces (état seulement, jamais le contenu).
// Lecture côté serveur (service role), limitée aux dossiers de sa société.
export default async function PartnerRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth')

  const db = createAdminClient()
  const partner = await loadPartnerContext(db, user.id)
  if (!partner?.partnerEnabled) redirect('/app/dashboard')
  const request = await loadPartnerRequest(db, partner.companyId, id)
  if (!request) notFound()

  const { stage, label } = partnerStage(request)
  const timeline = partnerTimeline(stage)
  const assisted = await loadAssistedRequest(db, id)
  const pieces = assisted && request.company_id ? (await loadDossierState(db, assisted)).checklist.required : []

  const lines = (request.line_items ?? []).filter(l => l.selected !== false)
  const offers = (request.offers ?? []).filter(o => o.status !== OS.refused && num(o.monthly_payment) != null)
  const picked = offers.find(o => o.selected || [OS.client_confirmed, OS.seela_validated, OS.leaser_confirmed].includes(o.status as never))
  const best = [...offers].sort((a, b) => (num(a.monthly_payment) ?? 0) - (num(b.monthly_payment) ?? 0))[0]
  const shown = picked ?? best
  const duration = shown?.duration_months ?? request.duration_months
  const end = request.status === RS.active ? contractEndDate(request.contract_start_date, duration) : null

  return (
    <div>
      <div className="h-12 flex items-center px-4 sm:px-6 border-b whitespace-nowrap overflow-hidden" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
        <Link href="/app/partenaire" className="text-sm" style={{ color: 'var(--ink-3)' }}>Mes clients</Link>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="mx-1.5"><path d="M4 2l4 4-4 4" stroke="var(--line-strong)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span className="text-sm font-medium truncate" style={{ color: 'var(--ink)' }}>{request.companies?.name ?? 'Client'}</span>
        <TopActions />
      </div>

      <div className="px-4 sm:px-8 py-6 sm:py-8 max-w-3xl flex flex-col gap-5">
        <div>
          <p className="ev-kicker mb-1">{requestLabel({ id })} · envoyé le {DATE(request.created_at)}</p>
          <h1 className="ev-display" style={{ fontSize: 24, color: 'var(--ink)' }}>{request.companies?.name ?? 'Client'}</h1>
          {request.companies?.siren && <p className="ev-mono text-xs mt-1" style={{ color: 'var(--ink-3)' }}>SIREN {request.companies.siren}</p>}
        </div>

        <section className="ev-card p-5">
          <div className="flex flex-wrap items-center gap-3 mb-3">
            <span className={stage === 'actif' ? 'ev-tag ev-tag--ok' : stage === 'refuse' ? 'ev-tag ev-tag--danger' : stage === 'client' ? 'ev-tag ev-tag--accent' : 'ev-tag'}>
              <span className="ev-tag__dot" />{label}
            </span>
          </div>
          <p className="text-sm mb-5" style={{ color: 'var(--ink-2)', lineHeight: 1.6 }}>{NEXT[stage]}</p>
          <ol className="flex flex-col sm:flex-row gap-3 sm:gap-2">
            {timeline.map((s, i) => (
              <li key={s.label} className="flex-1 flex sm:flex-col items-center sm:items-start gap-2">
                <span className="ev-mono text-xs w-6 h-6 rounded-full flex items-center justify-center shrink-0" style={{
                  background: s.state === 'done' ? 'var(--ink)' : s.state === 'current' ? 'var(--accent)' : 'var(--raised)',
                  color: s.state === 'todo' ? 'var(--ink-3)' : '#fff',
                }}>{s.state === 'done' ? '✓' : i + 1}</span>
                <span className="text-xs" style={{ color: s.state === 'todo' ? 'var(--ink-3)' : 'var(--ink)', fontWeight: s.state === 'current' ? 600 : 400 }}>{s.label}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="ev-card divide-y divide-[var(--line)]">
          {[
            ['Montant financé', `${EUR(num(request.total_amount))} HT`],
            ['Durée', duration ? `${duration} mois` : '—'],
            [picked ? 'Loyer choisi' : 'Loyer dès', shown ? `${EUR(num(shown.monthly_payment))} HT / mois` : 'Après l’analyse du dossier'],
            ...(request.supplier_name ? [['Devis', request.supplier_name]] : [['Devis', 'Demande sans devis']]),
            ...(end ? [['Fin du contrat', DATE(end)]] : []),
          ].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
              <span style={{ color: 'var(--ink-3)' }}>{k}</span>
              <span className={k === 'Devis' ? 'font-medium text-right' : 'ev-mono font-medium text-right'} style={{ color: 'var(--ink)' }}>{v}</span>
            </div>
          ))}
        </section>

        {lines.length > 0 && (
          <section>
            <p className="ev-kicker mb-2">Matériel</p>
            <div className="ev-card divide-y divide-[var(--line)]">
              {lines.map((l, i) => (
                <div key={i} className="flex items-start justify-between gap-4 px-5 py-3 text-sm">
                  <span style={{ color: 'var(--ink)' }}>{l.description ?? 'Ligne'}{num(l.quantity) && num(l.quantity)! > 1 ? ` × ${num(l.quantity)}` : ''}</span>
                  <span className="ev-mono shrink-0" style={{ color: 'var(--ink-2)' }}>{EUR(num(l.total_price))}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {pieces.length > 0 && (
          <section>
            <p className="ev-kicker mb-2">Pièces du dossier</p>
            <div className="ev-card divide-y divide-[var(--line)]">
              {pieces.map(p => (
                <div key={p.key} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
                  <span style={{ color: 'var(--ink)' }}>{p.label}</span>
                  <span className="text-xs shrink-0" style={{ color: p.status === 'validee' ? 'var(--ok)' : 'var(--ink-3)' }}>{PIECE_STATUS_LABEL[p.status]}</span>
                </div>
              ))}
            </div>
            <p className="text-xs mt-2" style={{ color: 'var(--ink-3)' }}>Votre client dépose ses pièces depuis son espace ; vous voyez leur état, pas leur contenu.</p>
          </section>
        )}

        <p className="text-xs" style={{ color: 'var(--ink-3)' }}>
          Montants indicatifs, hors assurance et services. Sous réserve d’acceptation du dossier par le financeur.
        </p>
      </div>
    </div>
  )
}
