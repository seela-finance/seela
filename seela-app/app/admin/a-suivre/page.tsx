import Link from 'next/link'
import { requireCapability } from '@/lib/admin'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { loadSubmissions } from '@/lib/transmission-store'
import { sinceLabel, submissionFollowUp } from '@/lib/transmission'
import { RS } from '@/lib/status'

// Lot 5 « Dossiers à suivre » (docs/transmission.md) : ce qui attend une action de l'équipe, par responsable.
// Rien n'est envoyé automatiquement : la page rappelle, l'équipe agit depuis la fiche dossier.

export const dynamic = 'force-dynamic'

type Item = { requestId: string; company: string; label: string; tag: { text: string; tone: string }; since: string; action: string; owner: string | null }

const TAGS: Record<string, { text: string; tone: string }> = {
  no_submission: { text: 'Dossier complet', tone: 'ev-tag--warning' },
  link_missing: { text: 'À envoyer', tone: 'ev-tag--warning' },
  link_unsent: { text: 'À envoyer', tone: 'ev-tag--warning' },
  not_opened: { text: 'Relance', tone: 'ev-tag--warning' },
  no_answer: { text: 'Relance', tone: 'ev-tag--warning' },
  link_expired: { text: 'Expiré', tone: '' },
  more_info: { text: 'Complément', tone: 'ev-tag--accent' },
  pieces: { text: 'À valider', tone: 'ev-tag--accent' },
  partner: { text: 'Distributeur', tone: 'ev-tag--accent' },
}

export default async function FollowUpPage() {
  const admin = await requireCapability('decide_requests')
  if (!isServiceRoleConfigured()) return <p className="ev-alert ev-alert--danger m-6">{SERVICE_ROLE_MISSING_MESSAGE}</p>
  const db = createAdminClient()
  const now = new Date()

  const [{ data: openSubs }, { data: assisted }, { data: admins }] = await Promise.all([
    db.from('request_submissions').select('request_id').in('status', ['pending', 'sent', 'more_info']),
    db.from('financing_requests').select('id, status, company_id, owner_id, completed_at, created_at, partner_company_id, invited_at')
      .not('assisted_at', 'is', null).in('status', [RS.draft, RS.submitted]),
    db.from('admins').select('user_id, name'),
  ])
  const adminName = new Map(((admins ?? []) as { user_id: string; name: string }[]).map(a => [a.user_id, a.name]))
  const assistedRows = (assisted ?? []) as { id: string; status: string; company_id: string | null; owner_id: string | null; completed_at: string | null; created_at: string; partner_company_id: string | null; invited_at: string | null }[]

  const requestIds = [...new Set([...(openSubs ?? []).map(s => (s as { request_id: string }).request_id), ...assistedRows.map(r => r.id)])]
  const [subs, { data: reqs }] = await Promise.all([
    loadSubmissions(db, requestIds),
    requestIds.length
      ? db.from('financing_requests').select('id, owner_id, company_id, companies(name)').in('id', requestIds)
      : Promise.resolve({ data: [] }),
  ])
  const reqInfo = new Map(((reqs ?? []) as unknown as { id: string; owner_id: string | null; company_id: string | null; companies: { name: string } | null }[])
    .map(r => [r.id, { company: r.companies?.name ?? 'Société', owner: r.owner_id }]))

  const items: Item[] = []
  for (const s of subs) {
    const f = submissionFollowUp(s, s.link, s.events, now)
    if (!f) continue
    const info = reqInfo.get(s.request_id)
    items.push({ requestId: s.request_id, company: info?.company ?? 'Société', label: f.label, tag: TAGS[f.kind], since: f.since, action: f.action, owner: info?.owner ?? null })
  }

  // Dossiers assistés complets sans aucun financeur
  const withSubs = new Set(subs.map(s => s.request_id))
  for (const r of assistedRows.filter(r => r.status === RS.submitted && !withSubs.has(r.id))) {
    const info = reqInfo.get(r.id)
    items.push({ requestId: r.id, company: info?.company ?? 'Société', label: 'Aucun financeur choisi', tag: TAGS.no_submission, since: r.completed_at ?? r.created_at, action: 'Choisir les financeurs', owner: r.owner_id })
  }

  // Dossiers envoyés par un distributeur, pas encore vérifiés : rien n'est parti chez le client
  for (const r of assistedRows.filter(r => r.status === RS.draft && r.partner_company_id && !r.invited_at)) {
    items.push({ requestId: r.id, company: reqInfo.get(r.id)?.company ?? 'Société', label: 'Dossier distributeur à vérifier', tag: TAGS.partner, since: r.created_at, action: 'Vérifier et inviter le client', owner: r.owner_id })
  }

  // Pièces déposées par les clients, en attente de l'équipe, sur les dossiers en préparation
  const preparing = assistedRows.filter(r => r.status === RS.draft && r.company_id)
  if (preparing.length) {
    const { data: docs } = await db.from('company_documents').select('company_id, created_at')
      .in('company_id', preparing.map(r => r.company_id!)).eq('status', 'en_verification').is('deleted_at', null)
    const byCompany = new Map<string, { n: number; oldest: string }>()
    for (const d of (docs ?? []) as { company_id: string; created_at: string }[]) {
      const cur = byCompany.get(d.company_id)
      byCompany.set(d.company_id, { n: (cur?.n ?? 0) + 1, oldest: cur && cur.oldest < d.created_at ? cur.oldest : d.created_at })
    }
    for (const r of preparing) {
      const p = byCompany.get(r.company_id!)
      if (!p) continue
      items.push({ requestId: r.id, company: reqInfo.get(r.id)?.company ?? 'Société', label: `${p.n} pièce${p.n > 1 ? 's' : ''} à valider`, tag: TAGS.pieces, since: p.oldest, action: 'Ouvrir les pièces', owner: r.owner_id })
    }
  }

  items.sort((a, b) => a.since.localeCompare(b.since))
  const groups = new Map<string, Item[]>()
  for (const it of items) {
    const key = it.owner ?? ''
    groups.set(key, [...(groups.get(key) ?? []), it])
  }
  const order = [...groups.keys()].sort((a, b) => Number(b === admin.userId) - Number(a === admin.userId) || Number(!!b) - Number(!!a))

  return (
    <div>
      <div className="h-12 flex items-center px-6 border-b" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
        <span className="text-sm font-medium" style={{ color: 'var(--ink)' }}>Dossiers à suivre</span>
      </div>
      <div className="px-6 py-6 flex flex-col gap-5">
        <div>
          <h1 className="ev-display" style={{ fontSize: 22, color: 'var(--ink)' }}>Dossiers à suivre</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--ink-3)' }}>
            Ce qui attend une action de l’équipe. Les délais comptent à partir de l’envoi noté sur la fiche : lien non ouvert après 2 jours ouvrés, sans réponse après 5.
          </p>
        </div>
        {items.length === 0 && <p className="ev-card px-4 py-6 text-sm" style={{ color: 'var(--ink-3)' }}>Rien à suivre pour l’instant.</p>}
        {order.map(owner => {
          const rows = groups.get(owner)!
          const name = owner ? (owner === admin.userId ? `${adminName.get(owner) ?? 'Vous'} (vous)` : adminName.get(owner) ?? 'Membre retiré') : 'Sans responsable'
          return (
            <section key={owner || 'none'} className="ev-card">
              <div className="px-4 py-3 flex items-center justify-between gap-3 border-b" style={{ borderColor: 'var(--line)' }}>
                <h2 className="text-sm font-medium">{name}</h2>
                <span className="ev-mono text-xs" style={{ color: 'var(--ink-3)' }}>{rows.length} à traiter</span>
              </div>
              <ul className="divide-y divide-[var(--line)]">
                {rows.map((it, i) => (
                  <li key={`${it.requestId}-${i}`} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1.5" data-testid="a-suivre">
                    <div className="flex-1 min-w-[14rem]">
                      <p className="text-sm font-medium">{it.company}</p>
                      <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{it.label} <span className={`ev-tag ${it.tag.tone} ml-1`}>{it.tag.text}</span></p>
                    </div>
                    <span className="ev-mono text-xs w-24" style={{ color: 'var(--ink-3)' }}>{sinceLabel(it.since, now)}</span>
                    <Link href={`/admin/dossiers/${it.requestId}`} className="ev-btn ev-btn--ghost ev-btn--sm">{it.action}</Link>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}
