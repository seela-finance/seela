import type { SupabaseClient } from '@supabase/supabase-js'
import { Section, fmtDateTime } from '@/components/admin/ui'
import { AddLeaserForm, SubmissionTools } from '@/components/admin/TransmissionTools'
import { loadSubmissions } from '@/lib/transmission-store'
import { CHANNEL_LABEL, linkActive, submissionView, type Channel, type Tone } from '@/lib/transmission'

const TAG: Record<Tone, string> = { neutral: 'ev-tag', accent: 'ev-tag ev-tag--accent', ok: 'ev-tag ev-tag--ok', warning: 'ev-tag ev-tag--warning', danger: 'ev-tag ev-tag--danger' }

/**
 * Fiche dossier, lot 5 : les financeurs consultés. Une rangée par financeur ; le lien se crée ici et l'équipe
 * l'envoie de sa boîte (aucun email automatique). Visible dès que le dossier est transmis à everlease.
 */
export default async function TransmissionSection({ db, request, canEdit }: {
  db: SupabaseClient
  request: { id: string; status: string; consent_at: string | null; assisted_at: string | null }
  canEdit: boolean
}) {
  const [subs, leasersRes, analysisRes] = await Promise.all([
    loadSubmissions(db, [request.id]),
    db.from('leasers').select('id, name, public_kind, transmission_channel, referent_name').eq('is_active', true).order('name'),
    db.from('credit_analyses').select('id').eq('request_id', request.id).limit(1),
  ])
  const analysisAvailable = (analysisRes.data ?? []).length > 0
  const used = new Set(subs.map(s => s.leaser_id))
  const available = ((leasersRes.data ?? []) as { id: string; name: string; public_kind: string | null; transmission_channel: string | null; referent_name: string | null }[])
    .filter(l => !used.has(l.id))
    .map(l => ({
      id: l.id, name: l.name,
      hint: [l.transmission_channel === 'portal' ? 'portail' : null, l.referent_name ? `contact : ${l.referent_name}` : 'contact à renseigner'].filter(Boolean).join(' · '),
    }))
  const now = new Date()

  return (
    <Section
      title="Financeurs"
      right={request.consent_at
        ? <span className="text-xs" style={{ color: 'var(--ink-3)' }}>Accord du client le {fmtDateTime(request.consent_at)}</span>
        : <span className="ev-tag ev-tag--warning">Sans accord</span>}
    >
      {!request.consent_at && (
        <p className="px-4 py-3 text-sm border-b" style={{ borderColor: 'var(--line)', color: 'var(--ink-2)' }}>
          {request.assisted_at
            ? 'Le client n’a pas encore donné son accord à la transmission : il le donne sur la page de son dossier.'
            : 'Demande transmise avant l’accord en ligne, ou par un partenaire : assurez-vous de l’accord du client avant d’envoyer un lien.'}
        </p>
      )}
      {request.status === 'draft' && (
        <p className="px-4 py-3 text-sm border-b" style={{ borderColor: 'var(--line)', color: 'var(--ink-2)' }} data-testid="transmission-incomplet">
          Dossier en préparation : le financeur ne verra que les pièces déjà validées. Les suivantes apparaîtront sur son lien au fil des validations.
        </p>
      )}
      {subs.length === 0 && <p className="px-4 py-4 text-sm" style={{ color: 'var(--ink-3)' }}>Aucun financeur consulté pour l’instant.</p>}
      <ul className="divide-y divide-[var(--line)]">
        {subs.map(s => {
          const view = submissionView(s, s.link, s.events, now)
          return (
            <li key={s.id} className="px-4 py-3" data-testid="financeur">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="flex-1 min-w-[14rem]">
                  <p className="text-sm"><span className="font-medium">{s.leaser_name}</span>
                    <span style={{ color: 'var(--ink-3)' }}>{s.leaser_type ? ` · ${s.leaser_type}` : ''}{s.channel !== 'link' ? ` · ${CHANNEL_LABEL[s.channel as Channel] ?? s.channel}` : ''}</span></p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--ink-3)' }}>{view.detail}</p>
                </div>
                <span className={TAG[view.tone]}>{view.label}</span>
              </div>
              {canEdit && (
                <div className="mt-2">
                  <SubmissionTools
                    submissionId={s.id} leaser={s.leaser_name} channel={s.channel} status={s.status}
                    hasActiveLink={linkActive(s.link, now)} hasLink={!!s.link && !s.link.revoked_at}
                    shareAnalysis={s.share_analysis} analysisAvailable={analysisAvailable} creditNoteName={s.credit_note_name}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {canEdit && (
        <div className="px-4 py-3 border-t" style={{ borderColor: 'var(--line)' }}>
          <AddLeaserForm requestId={request.id} leasers={available} />
        </div>
      )}
    </Section>
  )
}
