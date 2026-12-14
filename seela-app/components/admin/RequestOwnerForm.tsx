'use client'

import { useActionState } from 'react'
import { setRequestOwnerAction } from '@/app/admin/dossiers/[id]/actions'

// Responsable du dossier : reçoit les réponses du client (reply-to) et signe les emails de la plateforme.
export default function RequestOwnerForm({ requestId, ownerId, team, canEdit }: {
  requestId: string
  ownerId: string | null
  team: { id: string; name: string }[]
  canEdit: boolean
}) {
  const [state, save, saving] = useActionState(setRequestOwnerAction, null)
  const current = team.find(m => m.id === ownerId)?.name ?? null

  if (!canEdit) {
    return (
      <p className="px-4 py-3 text-sm" style={{ color: 'var(--ink-2)' }}>
        Responsable : <span style={{ color: 'var(--ink)' }}>{current ?? 'aucun'}</span>
      </p>
    )
  }
  return (
    <form action={save} className="px-4 py-3 flex flex-wrap items-center gap-3 border-b border-[var(--line)]">
      <input type="hidden" name="requestId" value={requestId} />
      <label htmlFor="request-owner" className="text-sm" style={{ color: 'var(--ink-2)' }}>Responsable du dossier</label>
      <select id="request-owner" name="ownerId" defaultValue={ownerId ?? ''} className="ev-input" style={{ width: 'auto', minWidth: 180 }}>
        <option value="">Aucun</option>
        {team.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <button type="submit" disabled={saving} className="ev-btn ev-btn--ghost ev-btn--sm">{saving ? 'En cours…' : 'Enregistrer le responsable'}</button>
      <p className="w-full text-xs" style={{ color: 'var(--ink-3)' }}>
        Il reçoit les réponses du client et signe les emails de la plateforme. Sans responsable, les réponses vont à contact@everlease.fr.
      </p>
      {state && <p role="status" className="w-full text-sm" style={{ color: state.ok ? 'var(--ok)' : 'var(--danger)' }}>{state.message}</p>}
    </form>
  )
}
