'use client'

import Spinner from '@/components/admin/Spinner'
import { useActionState, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES } from '@/lib/documents'
import { EXTRA_PIECES } from '@/lib/dossier'
import { PIECE_INFO, type ChecklistRow } from '@/lib/pieces'
import {
  addRequestPieceAction, attachTeamPieceAction, inviteClientAction, removeRequestPieceAction, teamUploadUrlAction, toggleRemindersAction,
  type DossierActionState,
} from '@/app/admin/dossier-actions'

function Feedback({ state }: { state: DossierActionState }) {
  if (!state) return null
  return <p role="status" className={`mt-2 text-sm ${state.ok ? 'ev-alert ev-alert--ok' : 'ev-alert ev-alert--danger'}`}>{state.message}</p>
}

/** Sur une pièce demandée : déposer le fichier reçu à la place du client, ou retirer la demande. */
export function RequestPieceTools({ requestId, row }: { requestId: string; row: ChecklistRow }) {
  const input = useRef<HTMLInputElement>(null)
  const [state, remove, pending] = useActionState<DossierActionState, FormData>(removeRequestPieceAction, null)
  const [upload, setUpload] = useState<DossierActionState>(null)
  const [busy, setBusy] = useState(false)
  const perRequest = PIECE_INFO[row.kind].perRequest
  const canUpload = perRequest && (row.status === 'a_deposer' || row.status === 'refusee')

  async function send(file: File) {
    setUpload(null)
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) { setUpload({ ok: false, message: 'Format non supporté : PDF, JPG ou PNG.' }); return }
    if (file.size > MAX_DOCUMENT_BYTES) { setUpload({ ok: false, message: 'Fichier trop volumineux (20 Mo max).' }); return }
    setBusy(true)
    const url = await teamUploadUrlAction({ requestId, requestPieceId: row.requestPieceId!, fileName: file.name, mimeType: file.type, size: file.size })
    const stored = url.ok ? await createClient().storage.from('documents').uploadToSignedUrl(url.path, url.token, file, { contentType: file.type }) : null
    const result = url.ok && !stored?.error
      ? await attachTeamPieceAction({ requestId, requestPieceId: row.requestPieceId!, path: url.path, fileName: file.name, mimeType: file.type, size: file.size })
      : { ok: false, message: url.ok ? 'Envoi impossible, réessayez.' : url.message }
    setBusy(false)
    setUpload(result)
    if (input.current) input.current.value = ''
  }

  if (!row.requestPieceId) return null
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-3">
        {canUpload && (
          <>
            <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="hidden" aria-label={`Déposer pour le client : ${row.label}`} onChange={e => { const f = e.target.files?.[0]; if (f) send(f) }} />
            <button type="button" disabled={busy} aria-busy={busy} onClick={() => input.current?.click()} className="ev-btn ev-btn--ghost ev-btn--sm">{busy ? <><Spinner />Envoi…</> : 'Déposer le fichier reçu'}</button>
          </>
        )}
        {row.status !== 'validee' && (
          <form action={remove}>
            <input type="hidden" name="requestId" value={requestId} />
            <input type="hidden" name="requestPieceId" value={row.requestPieceId} />
            <button type="submit" disabled={pending} className="text-xs underline inline-flex items-center gap-1.5" style={{ color: 'var(--ink-3)' }}>{pending && <Spinner />}{pending ? 'Retrait…' : 'Retirer la demande'}</button>
          </form>
        )}
      </div>
      <Feedback state={upload ?? state} />
    </div>
  )
}

/** Demander une pièce de plus au client, avec un motif facultatif. */
export function AddPieceForm({ requestId }: { requestId: string }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<string>('kbis')
  const [state, submit, pending] = useActionState<DossierActionState, FormData>(addRequestPieceAction, null)
  if (!open) {
    return (
      <div className="px-4 py-3">
        <button type="button" onClick={() => setOpen(true)} className="ev-btn ev-btn--ghost ev-btn--sm">+ Demander une pièce</button>
        <Feedback state={state} />
      </div>
    )
  }
  return (
    <form action={submit} className="px-4 py-3 grid gap-2">
      <input type="hidden" name="requestId" value={requestId} />
      <div className="grid gap-2 sm:grid-cols-2">
        <select name="kind" value={kind} onChange={e => setKind(e.target.value)} className="ev-input" aria-label="Pièce">
          {EXTRA_PIECES.map(k => <option key={k} value={k}>{k === 'autre' ? 'Autre pièce…' : PIECE_INFO[k].label}</option>)}
        </select>
        {kind === 'autre' && <input name="label" required className="ev-input" placeholder="Nom de la pièce" aria-label="Nom de la pièce" />}
      </div>
      <input name="reason" className="ev-input" placeholder="Motif montré au client (facultatif)" aria-label="Motif montré au client" />
      <div className="flex items-center gap-2">
        <button type="submit" disabled={pending} className="ev-btn ev-btn--primary ev-btn--sm">Demander au client</button>
        <button type="button" onClick={() => setOpen(false)} className="text-xs underline" style={{ color: 'var(--ink-3)' }}>Annuler</button>
      </div>
      <Feedback state={state} />
    </form>
  )
}

/** Envoyer ou renvoyer l'invitation. */
export function InviteButton({ requestId, already }: { requestId: string; already: boolean }) {
  const [state, submit, pending] = useActionState<DossierActionState, FormData>(inviteClientAction, null)
  return (
    <form action={submit}>
      <input type="hidden" name="requestId" value={requestId} />
      <button type="submit" disabled={pending} className={`ev-btn ${already ? 'ev-btn--ghost' : 'ev-btn--primary'} ev-btn--sm`}>
        {pending ? 'Envoi…' : already ? 'Renvoyer l’invitation' : 'Envoyer l’invitation'}
      </button>
      <Feedback state={state} />
    </form>
  )
}

/** Pause des relances automatiques. */
export function RemindersToggle({ requestId, paused }: { requestId: string; paused: boolean }) {
  const [state, submit, pending] = useActionState<DossierActionState, FormData>(toggleRemindersAction, null)
  return (
    <form action={submit}>
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="pause" value={paused ? '0' : '1'} />
      <button type="submit" disabled={pending} className="ev-btn ev-btn--ghost ev-btn--sm">{paused ? 'Reprendre les relances' : 'Mettre les relances en pause'}</button>
      <Feedback state={state} />
    </form>
  )
}
