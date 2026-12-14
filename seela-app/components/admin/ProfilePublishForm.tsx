'use client'

import { useActionState } from 'react'
import { publishProfileAction, type PieceReviewState } from '@/app/admin/pieces-actions'
import { FINANCEUR_TYPES, FINANCEUR_TYPE_LABEL, PROFILE_STEPS } from '@/lib/profile'

/**
 * Étapes 3 et 4 de « Mon profil » : l'équipe publie son analyse, et coche les types de financeur dont la société
 * remplit les critères. Le client ne voit que des types, jamais un nom, avec la mention « Sous réserve ».
 */
export default function ProfilePublishForm({ companyId, step, reviewedAt, criteria, canEdit }: {
  companyId: string; step: number; reviewedAt: string | null; criteria: string[]; canEdit: boolean
}) {
  const [state, submit, pending] = useActionState<PieceReviewState, FormData>(publishProfileAction, null)
  return (
    <form action={submit} className="px-5 py-4 grid gap-3">
      <input type="hidden" name="companyId" value={companyId} />
      <p className="text-sm" style={{ color: 'var(--ink-2)' }}>
        Le client voit : <span style={{ color: 'var(--ink)', fontWeight: 500 }}>étape {step} · {PROFILE_STEPS[step - 1]}</span>
        {reviewedAt && <span style={{ color: 'var(--ink-3)' }}> · publiée le {new Date(reviewedAt).toLocaleDateString('fr-FR')}</span>}
      </p>
      <fieldset className="grid gap-1.5" disabled={!canEdit}>
        <legend className="text-xs mb-1" style={{ color: 'var(--ink-3)' }}>Correspond aux critères de (types seulement, affichés une fois le profil complet)</legend>
        {FINANCEUR_TYPES.map(t => (
          <label key={t} className="flex items-center gap-2 text-sm" style={{ color: 'var(--ink)' }}>
            <input type="checkbox" name="criteria" value={t} defaultChecked={criteria.includes(t)} /> {FINANCEUR_TYPE_LABEL[t]}
          </label>
        ))}
      </fieldset>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className="ev-btn ev-btn--primary ev-btn--sm">{pending ? 'En cours…' : 'Publier l’analyse'}</button>
          {reviewedAt && <button type="submit" name="withdraw" value="1" disabled={pending} className="text-xs underline" style={{ color: 'var(--ink-3)' }}>Retirer la publication</button>}
        </div>
      )}
      {state && <p role="status" className="text-sm" style={{ color: state.ok ? 'var(--ok)' : 'var(--danger)' }}>{state.message}</p>}
    </form>
  )
}
