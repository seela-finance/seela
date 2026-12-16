'use client'

import { useActionState, useState } from 'react'
import { dispensePieceAction, reviewPieceAction, type PieceReviewState } from '@/app/admin/pieces-actions'
import { PIECE_STATUS_LABEL, type ChecklistRow, type PieceCheck } from '@/lib/pieces'
import { RequestPieceTools } from '@/components/admin/AssistedTools'
import { ProfilePieceUpload } from '@/components/admin/TeamPieceUpload'

export type PieceView = ChecklistRow & { previewUrl: string | null; uploadedAt: string | null }

const TAG: Record<ChecklistRow['status'], string> = {
  a_deposer: 'ev-tag ev-tag--warning',
  a_mettre_a_jour: 'ev-tag ev-tag--warning',
  en_verification: 'ev-tag ev-tag--accent',
  validee: 'ev-tag ev-tag--ok',
  refusee: 'ev-tag ev-tag--danger',
  dispensee: 'ev-tag',
}

function Feedback({ state }: { state: PieceReviewState }) {
  if (!state) return null
  return <p role="status" className={`mt-2 ${state.ok ? 'ev-alert ev-alert--ok' : 'ev-alert ev-alert--danger'}`}>{state.message}</p>
}

const mark = (ok: boolean | null) => (ok === true ? '✓' : ok === false ? '✗' : '?')
const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`

/** Lecture de la pièce par Claude à son dépôt : indicative, l'équipe tranche. */
function AiReading({ check }: { check: PieceCheck }) {
  const amounts = [check.revenue != null ? `CA ${eur(check.revenue)}` : null, check.net_result != null ? `résultat ${eur(check.net_result)}` : null].filter(Boolean)
  return (
    <div className="mt-1.5 text-xs" style={{ color: 'var(--ink-2)' }}>
      <p><span className="ev-kicker" style={{ fontSize: 10 }}>Lecture Claude</span>{' '}
        {mark(check.kind_ok)} pièce · {mark(check.company_ok)} société · {mark(check.period_ok)} période{check.summary ? ` · ${check.summary}` : ''}
      </p>
      {amounts.length > 0 && <p className="ev-mono" style={{ color: 'var(--ink-3)' }}>{amounts.join(' · ')}</p>}
      {check.issues.length > 0 && <p style={{ color: 'var(--danger)' }}>{check.issues.join(' ')}</p>}
    </div>
  )
}

/** Décision sur une pièce déposée : valider, ou refuser avec un motif envoyé au client. */
function ReviewForm({ row, companyId, requestId }: { row: PieceView; companyId: string; requestId?: string }) {
  const [refusing, setRefusing] = useState(false)
  // Décision enregistrée : le champ de motif se referme, le message reste
  const [state, submit, pending] = useActionState<PieceReviewState, FormData>(async (prev, form) => {
    const result = await reviewPieceAction(prev, form)
    if (result?.ok) setRefusing(false)
    return result
  }, null)
  if (!row.doc) return null
  return (
    <form action={submit} className="mt-2">
      <input type="hidden" name="pieceId" value={row.doc.id} />
      <input type="hidden" name="companyId" value={companyId} />
      {requestId && <input type="hidden" name="requestId" value={requestId} />}
      {refusing && (
        <textarea name="note" rows={2} required defaultValue={row.doc.ai_check?.suggested_note ?? ''} placeholder="Motif pour le client (illisible, périmée, mauvais document…)" className="ev-input mb-2" />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {row.status !== 'validee' && (
          <button type="submit" name="decision" value="validee" disabled={pending} className="ev-btn ev-btn--primary ev-btn--sm">Valider</button>
        )}
        {!refusing ? (
          row.status !== 'refusee' && <button type="button" onClick={() => setRefusing(true)} className="ev-btn ev-btn--ghost ev-btn--sm">Refuser</button>
        ) : (
          <>
            <button type="submit" name="decision" value="refusee" disabled={pending} className="ev-btn ev-btn--danger ev-btn--sm">Confirmer le refus</button>
            <button type="button" onClick={() => setRefusing(false)} className="text-xs underline" style={{ color: 'var(--ink-3)' }}>Annuler</button>
          </>
        )}
      </div>
      <Feedback state={state} />
    </form>
  )
}

/** Dispense d'une pièce non déposée (motif interne). */
function DispenseForm({ row, companyId }: { row: PieceView; companyId: string }) {
  const [state, submit, pending] = useActionState<PieceReviewState, FormData>(dispensePieceAction, null)
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <div className="mt-2">
        <button type="button" onClick={() => setOpen(true)} className="text-xs underline" style={{ color: 'var(--ink-3)' }}>Dispenser cette pièce</button>
        <Feedback state={state} />
      </div>
    )
  }
  return (
    <form action={submit} className="mt-2">
      <input type="hidden" name="companyId" value={companyId} />
      <input type="hidden" name="kind" value={row.kind} />
      {row.year && <input type="hidden" name="year" value={row.year} />}
      <textarea name="note" rows={2} required placeholder="Motif interne (ex. : le financeur a déjà les comptes)" className="ev-input mb-2" />
      <div className="flex items-center gap-2">
        <button type="submit" disabled={pending} className="ev-btn ev-btn--ghost ev-btn--sm">Enregistrer la dispense</button>
        <button type="button" onClick={() => setOpen(false)} className="text-xs underline" style={{ color: 'var(--ink-3)' }}>Annuler</button>
      </div>
      <Feedback state={state} />
    </form>
  )
}

/** Pièces d'une société dans le back-office : état, aperçu (lien temporaire), décision. */
/** `requestId` : pièces d'un dossier assisté (lot 4), avec le dépôt par l'équipe et le retrait d'une demande. */
export default function PiecesCard({ companyId, rows, canEdit, title, requestId }: { companyId: string; rows: PieceView[]; canEdit: boolean; title?: string; requestId?: string }) {
  if (rows.length === 0) return null
  return (
    <div>
      {title && <p className="ev-kicker px-4 pt-3">{title}</p>}
      <ul className="divide-y divide-[var(--line)]">
        {rows.map(row => (
          <li key={row.key} className="px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium" style={{ color: 'var(--ink)' }}>
                  {row.label}
                  {row.requestPieceId && row.why && <span className="block text-xs font-normal" style={{ color: 'var(--ink-3)' }}>Motif client : {row.why}</span>}
                  {row.tier !== 'requis' && <span className="ml-2 text-xs font-normal" style={{ color: 'var(--ink-3)' }}>{row.tier === 'bonus' ? 'en plus' : 'hors liste'}</span>}
                </p>
                <p className="text-xs" style={{ color: 'var(--ink-3)' }}>
                  {row.previewUrl ? (
                    <a href={row.previewUrl} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: 'var(--ink-2)' }}>{row.doc?.file_name ?? 'Ouvrir le fichier'}</a>
                  ) : row.doc?.file_name ?? row.hint}
                  {row.uploadedAt && ` · déposée le ${new Date(row.uploadedAt).toLocaleDateString('fr-FR')}`}
                </p>
                {row.validUntil && <p className="text-xs mt-0.5" style={{ color: row.status === 'a_mettre_a_jour' ? 'var(--danger)' : 'var(--ink-3)' }}>{row.status === 'a_mettre_a_jour' ? 'Expirée le' : 'Valable jusqu’au'} {new Date(`${row.validUntil}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' })}</p>}
                {row.doc?.ai_check && row.status !== 'dispensee' && <AiReading check={row.doc.ai_check} />}
                {row.doc?.review_note && row.status !== 'en_verification' && (
                  <p className="text-xs mt-0.5" style={{ color: row.status === 'refusee' ? 'var(--danger)' : 'var(--ink-3)' }}>Motif : {row.doc.review_note}</p>
                )}
              </div>
              <span className={`${TAG[row.status]} shrink-0`}><span className="ev-tag__dot" />{PIECE_STATUS_LABEL[row.status]}</span>
            </div>
            {canEdit && row.doc && row.status !== 'dispensee' && <ReviewForm row={row} companyId={companyId} requestId={requestId} />}
            {canEdit && row.status === 'a_deposer' && row.tier === 'requis' && !row.requestPieceId && <DispenseForm row={row} companyId={companyId} />}
            {canEdit && requestId && row.requestPieceId && <RequestPieceTools requestId={requestId} row={row} />}
            {canEdit && <ProfilePieceUpload companyId={companyId} row={row} requestId={requestId} />}
          </li>
        ))}
      </ul>
    </div>
  )
}
