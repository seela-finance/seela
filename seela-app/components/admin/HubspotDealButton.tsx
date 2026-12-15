'use client'

import { useActionState } from 'react'
import { createHubspotDealAction } from '@/app/admin/dossiers/[id]/actions'
import Spinner from '@/components/admin/Spinner'

// Dossier sans affaire HubSpot (création refusée, panne) : l'équipe relance la création depuis la fiche.
export default function HubspotDealButton({ requestId }: { requestId: string }) {
  const [state, create, creating] = useActionState(createHubspotDealAction, null)
  return (
    <form action={create} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="requestId" value={requestId} />
      <button type="submit" disabled={creating} aria-busy={creating} className="ev-btn ev-btn--ghost ev-btn--sm">{creating ? <><Spinner />Création…</> : 'Créer l’affaire HubSpot'}</button>
      {state && <p role="status" className="text-xs" style={{ color: state.ok ? 'var(--ok)' : 'var(--danger)' }}>{state.message}</p>}
    </form>
  )
}
