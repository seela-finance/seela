import type { SupabaseClient } from '@supabase/supabase-js'
import PiecesCard, { type PieceView } from '@/components/admin/PiecesCard'
import { AddPieceForm, InviteButton, RemindersToggle } from '@/components/admin/AssistedTools'
import { OtherProfilePieceUpload } from '@/components/admin/TeamPieceUpload'
import { Section, eur, fmtDate, fmtDateTime } from '@/components/admin/ui'
import { dossierToDo, nextReminder, SITUATION_INFO } from '@/lib/dossier'
import { lastClientActivity, loadDossierState, type AssistedRequest } from '@/lib/dossier-store'
import { piecePreviewUrl } from '@/lib/pieces-store'
import type { ChecklistRow } from '@/lib/pieces'
import { RS } from '@/lib/status'

const withPreview = (db: SupabaseClient, rows: ChecklistRow[]): Promise<PieceView[]> =>
  Promise.all(rows.map(async row => ({
    ...row,
    previewUrl: row.doc ? await piecePreviewUrl(db, row.doc) : null,
    uploadedAt: row.doc && row.status !== 'dispensee' ? row.doc.created_at : null,
  })))

/** Fiche dossier, lot 4 : le besoin préparé par l'équipe, les pièces demandées, l'invitation et les relances. */
export default async function AssistedSection({ db, request, canEdit }: { db: SupabaseClient; request: AssistedRequest; canEdit: boolean }) {
  const { checklist, progress } = await loadDossierState(db, request)
  const [required, bonus, lastActivity] = await Promise.all([
    withPreview(db, checklist.required), withPreview(db, checklist.bonus), lastClientActivity(db, request),
  ])
  const preparing = request.status === RS.draft
  const next = nextReminder({
    status: request.status, invitedAt: request.invited_at, lastClientActivityAt: lastActivity, reminderCount: request.reminder_count,
    pausedAt: request.reminders_paused_at, completedAt: request.completed_at, toDo: dossierToDo(checklist).length,
  })
  const noReminder = !preparing ? 'dossier transmis' : !request.invited_at ? 'invitation pas encore envoyée'
    : request.reminders_paused_at ? 'relances en pause' : request.reminder_count >= 2 ? 'les deux relances sont parties' : 'rien à déposer côté client'

  return (
    <>
      <Section
        title={request.partner_company_id ? "Dossier apporté par un distributeur" : "Dossier préparé par l’équipe"}
        right={progress.complete || !preparing
          ? <span className="ev-tag ev-tag--ok">Complet</span>
          : <span className="ev-mono text-xs" style={{ color: 'var(--ink-3)' }} data-testid="progression-dossier">{progress.done} / {progress.total}</span>}
      >
        <dl className="divide-y divide-[var(--line)] text-sm">
          <div className="px-4 py-2.5 grid sm:grid-cols-[140px_1fr] gap-1"><dt style={{ color: 'var(--ink-3)' }}>Besoin</dt><dd style={{ color: 'var(--ink)' }}>{request.asset_label ?? '—'} · <span className="ev-mono">{eur(request.total_amount == null ? null : Number(request.total_amount))} HT</span> · {request.duration_months ?? '—'} mois</dd></div>
          <div className="px-4 py-2.5 grid sm:grid-cols-[140px_1fr] gap-1"><dt style={{ color: 'var(--ink-3)' }}>Situation</dt><dd style={{ color: 'var(--ink)' }}>{(request.situations ?? []).map(s => SITUATION_INFO[s]?.label ?? s).join(' · ') || 'Aucune particularité'}</dd></div>
          {request.hubspot_deal_url && (
            <div className="px-4 py-2.5 grid sm:grid-cols-[140px_1fr] gap-1"><dt style={{ color: 'var(--ink-3)' }}>HubSpot</dt><dd><a href={request.hubspot_deal_url} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: 'var(--ink-2)' }}>Ouvrir l’affaire</a></dd></div>
          )}
        </dl>
        <div className="border-t" style={{ borderColor: 'var(--line)' }}>
          <PiecesCard companyId={request.company_id!} rows={required} canEdit={canEdit} title="Pièces demandées" requestId={request.id} />
          {bonus.length > 0 && <PiecesCard companyId={request.company_id!} rows={bonus} canEdit={canEdit} title="Pour renforcer le dossier (facultatif)" requestId={request.id} />}
        </div>
        {canEdit && preparing && (
          <div className="border-t flex flex-wrap" style={{ borderColor: 'var(--line)' }}>
            <AddPieceForm requestId={request.id} />
            <OtherProfilePieceUpload companyId={request.company_id!} requestId={request.id} />
          </div>
        )}
      </Section>

      <Section title="Invitation et relances" right={request.reminders_paused_at ? <span className="ev-tag">En pause</span> : null}>
        <ul className="divide-y divide-[var(--line)] text-sm">
          <li className="px-4 py-2.5 grid sm:grid-cols-[140px_1fr] gap-1">
            <span style={{ color: 'var(--ink-3)' }}>Contact</span>
            <span style={{ color: 'var(--ink)' }}>{[request.invited_name, request.invited_email].filter(Boolean).join(' · ') || '—'}</span>
          </li>
          <li className="px-4 py-2.5 grid sm:grid-cols-[140px_1fr] gap-1">
            <span style={{ color: 'var(--ink-3)' }}>Invitation</span>
            <span style={{ color: 'var(--ink)' }} data-testid="etat-invitation">
              {request.invited_at ? `Envoyée le ${fmtDateTime(request.invited_at)}` : 'Pas encore envoyée'}
              {request.client_joined_at ? ` · espace ouvert le ${fmtDateTime(request.client_joined_at)}` : ''}
            </span>
          </li>
          <li className="px-4 py-2.5 grid sm:grid-cols-[140px_1fr] gap-1">
            <span style={{ color: 'var(--ink-3)' }}>Relances</span>
            <span style={{ color: 'var(--ink)' }} data-testid="prochaine-relance">
              {request.reminder_count > 0 ? `${request.reminder_count} envoyée${request.reminder_count > 1 ? 's' : ''}${request.last_reminder_at ? `, la dernière le ${fmtDate(request.last_reminder_at)}` : ''} · ` : ''}
              {next ? `Relance ${next.n} prévue le ${fmtDate(next.dueAt.toISOString())} à 9 h, si rien n’arrive d’ici là` : `Aucune relance prévue (${noReminder})`}
            </span>
          </li>
          {lastActivity && (
            <li className="px-4 py-2.5 grid sm:grid-cols-[140px_1fr] gap-1">
              <span style={{ color: 'var(--ink-3)' }}>Dernière action</span>
              <span style={{ color: 'var(--ink)' }}>{fmtDateTime(lastActivity)}</span>
            </li>
          )}
        </ul>
        {canEdit && preparing && (
          <div className="px-4 py-3 flex flex-wrap items-start gap-3 border-t" style={{ borderColor: 'var(--line)' }}>
            {request.invited_email && <InviteButton requestId={request.id} already={!!request.invited_at} />}
            <RemindersToggle requestId={request.id} paused={!!request.reminders_paused_at} />
          </div>
        )}
        <p className="px-4 pb-3 text-xs" style={{ color: 'var(--ink-3)' }}>Chaque dépôt du client repousse la relance suivante. Les emails envoyés sont listés dans « Emails au client ».</p>
      </Section>
    </>
  )
}
