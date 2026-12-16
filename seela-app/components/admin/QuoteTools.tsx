'use client'

import Spinner from '@/components/admin/Spinner'
import { useActionState, useRef, useState, useTransition } from 'react'
import { createClient } from '@/lib/supabase/client'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES } from '@/lib/documents'
import {
  addQuoteAction, excludeQuoteAction, quoteUploadAction, restoreQuoteAction, toggleLineAction, type QuoteActionState,
} from '@/app/admin/quote-actions'

// Plusieurs devis par dossier : outils de l'équipe sur la fiche dossier (Server Actions dans app/admin/quote-actions.ts).

function Feedback({ state }: { state: QuoteActionState }) {
  if (!state) return null
  return <p role="status" className={`mt-2 text-sm ${state.ok ? 'ev-alert ev-alert--ok' : 'ev-alert ev-alert--danger'}`}>{state.message}</p>
}

/** « + Ajouter un devis » : le fichier part dans le dossier, Claude le lit, ses lignes rejoignent le dossier. */
export function AddQuoteButton({ requestId }: { requestId: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<QuoteActionState>(null)
  const [busy, setBusy] = useState(false)

  async function send(file: File) {
    setState(null)
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) { setState({ ok: false, message: 'Format non supporté : PDF, JPG ou PNG.' }); return }
    if (file.size > MAX_DOCUMENT_BYTES) { setState({ ok: false, message: 'Fichier trop volumineux (20 Mo max).' }); return }
    setBusy(true)
    const url = await quoteUploadAction({ requestId, fileName: file.name, mimeType: file.type, size: file.size })
    const stored = url.ok ? await createClient().storage.from('documents').uploadToSignedUrl(url.path, url.token, file, { contentType: file.type }) : null
    const result = url.ok && !stored?.error
      ? await addQuoteAction({ requestId, path: url.path })
      : { ok: false, message: url.ok ? 'Envoi impossible, réessayez.' : url.message }
    setBusy(false)
    setState(result)
    if (input.current) input.current.value = ''
  }

  return (
    <div className="px-4 py-3">
      <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" aria-label="Fichier du devis à ajouter au dossier" onChange={e => { const f = e.target.files?.[0]; if (f) send(f) }} />
      <button type="button" disabled={busy} aria-busy={busy} onClick={() => input.current?.click()} className="ev-btn ev-btn--ghost ev-btn--sm">
        {busy ? <><Spinner />Claude lit le devis…</> : '+ Ajouter un devis'}
      </button>
      {busy && <p role="status" className="text-xs mt-1" style={{ color: 'var(--ink-3)' }}>Environ 20 secondes : ses lignes chiffrées seront cochées et le montant recalculé.</p>}
      <Feedback state={state} />
    </div>
  )
}

/** Écarter un devis (motif obligatoire), ou le réintégrer. */
export function QuoteExclusion({ requestId, quoteId, excluded }: { requestId: string; quoteId: string; excluded: boolean }) {
  const [open, setOpen] = useState(false)
  const [excludeState, exclude, excluding] = useActionState<QuoteActionState, FormData>(excludeQuoteAction, null)
  const [restoreState, restore, restoring] = useActionState<QuoteActionState, FormData>(restoreQuoteAction, null)

  // Le message reste affiché quand le devis change d'état (écarté → « Réintégrer », et l'inverse)
  const feedback = <Feedback state={excluded ? excludeState : restoreState} />
  if (excluded) {
    return (
      <div>
        <form action={restore}>
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="quoteId" value={quoteId} />
          <button type="submit" disabled={restoring} className="ev-btn ev-btn--ghost ev-btn--sm">{restoring ? <><Spinner />Réintégration…</> : 'Réintégrer'}</button>
        </form>
        {restoreState && !restoreState.ok ? <Feedback state={restoreState} /> : feedback}
      </div>
    )
  }
  return (
    <div>
      {!open || excludeState?.ok ? (
        <button type="button" onClick={() => setOpen(true)} className="text-xs underline" style={{ color: 'var(--ink-3)' }}>Écarter ce devis</button>
      ) : (
        <form action={exclude} className="grid gap-2" style={{ minWidth: 240 }}>
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="quoteId" value={quoteId} />
          <label className="block">
            <span className="ev-label">Motif (journal interne)</span>
            <input name="reason" required minLength={3} maxLength={300} className="ev-input" placeholder="Matériel d’occasion refusé par le financeur" />
          </label>
          <div className="flex items-center gap-2">
            <button type="submit" disabled={excluding} className="ev-btn ev-btn--primary ev-btn--sm">{excluding ? <><Spinner />Écart…</> : 'Écarter'}</button>
            <button type="button" onClick={() => setOpen(false)} className="text-xs underline" style={{ color: 'var(--ink-3)' }}>Annuler</button>
          </div>
        </form>
      )}
      {excludeState && !excludeState.ok ? <Feedback state={excludeState} /> : feedback}
    </div>
  )
}

/** Case « financée » d'une ligne : le montant du dossier suit. */
export function LineToggle({ requestId, lineId, selected, label, disabled }: { requestId: string; lineId: string; selected: boolean; label: string; disabled?: boolean }) {
  const [checked, setChecked] = useState(selected)
  const [state, setState] = useState<QuoteActionState>(null)
  const [pending, start] = useTransition()
  return (
    <span className="inline-flex flex-col">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled || pending}
        aria-label={`Financer : ${label}`}
        className="w-4 h-4"
        style={{ accentColor: 'var(--accent)' }}
        onChange={e => {
          const next = e.target.checked
          setChecked(next)
          start(async () => {
            const result = await toggleLineAction({ requestId, lineId, selected: next })
            if (!result?.ok) setChecked(!next)
            setState(result?.ok ? null : result)
          })
        }}
      />
      {state && <span role="alert" className="text-xs mt-1" style={{ color: 'var(--danger)' }}>{state.message}</span>}
    </span>
  )
}
