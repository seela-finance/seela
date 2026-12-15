'use client'

import { useActionState } from 'react'
import { giveConsentAction, type ConsentState } from '@/app/app/offres/consent-actions'
import { CONSENT_TEXT } from '@/lib/transmission-text'

/** Accord du client à la transmission de son dossier (lot 5), demandé une fois sur la page du dossier. */
export default function ConsentBox({ requestId }: { requestId: string }) {
  const [state, submit, pending] = useActionState<ConsentState, FormData>(giveConsentAction, null)
  return (
    <section className="ev-card px-4 sm:px-5 py-4" aria-label="Votre accord">
      <form action={submit}>
        <input type="hidden" name="requestId" value={requestId} />
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" name="consent" required className="mt-0.5 w-5 h-5 shrink-0" style={{ accentColor: 'var(--accent)' }} />
          <span className="text-sm" style={{ color: 'var(--ink-2)', lineHeight: 1.6 }}>
            <span className="font-medium" style={{ color: 'var(--ink)' }}>{CONSENT_TEXT}</span>
            <span className="block text-xs mt-1" style={{ color: 'var(--ink-3)' }}>
              Seules les pièces de votre société et de ce dossier sont transmises. Votre dossier part dès votre accord et vos pièces validées.
            </span>
          </span>
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className="ev-btn ev-btn--primary ev-btn--sm">{pending ? 'Enregistrement…' : 'Donner mon accord'}</button>
          {state && <p role="status" className="text-sm" style={{ color: state.ok ? 'var(--ok)' : 'var(--danger)' }}>{state.message}</p>}
        </div>
      </form>
    </section>
  )
}
