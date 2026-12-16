'use client'

import { useRef, useState } from 'react'
import Spinner from '@/components/admin/Spinner'
import { createClient } from '@/lib/supabase/client'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES } from '@/lib/documents'
import { PIECE_INFO, TEAM_PROFILE_KINDS, latestLiasseYear, type ChecklistRow, type PieceKind } from '@/lib/pieces'
import { attachTeamProfilePieceAction, teamProfileUploadUrlAction, type PieceReviewState } from '@/app/admin/pieces-actions'

// Pièces du profil que le client nous a déjà envoyées (par email…) : l'équipe les dépose à sa place,
// pour ne pas les lui redemander. Validées d'office, lues par Claude (app/admin/pieces-actions.ts).

const UPLOADABLE: ChecklistRow['status'][] = ['a_deposer', 'a_mettre_a_jour', 'refusee']

/** Envoie le fichier dans le dossier de la société, puis l'enregistre. */
async function sendProfilePiece(input: { companyId: string; kind: PieceKind; year: number | null; requestId?: string; file: File }): Promise<PieceReviewState> {
  const { file } = input
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) return { ok: false, message: 'Format non supporté : PDF, JPG ou PNG.' }
  if (file.size > MAX_DOCUMENT_BYTES) return { ok: false, message: 'Fichier trop volumineux (20 Mo max).' }
  const meta = { companyId: input.companyId, kind: input.kind, year: input.year, fileName: file.name, mimeType: file.type, size: file.size }
  const url = await teamProfileUploadUrlAction(meta)
  if (!url.ok) return { ok: false, message: url.message }
  const stored = await createClient().storage.from('documents').uploadToSignedUrl(url.path, url.token, file, { contentType: file.type })
  if (stored.error) return { ok: false, message: 'Envoi impossible, réessayez.' }
  return attachTeamProfilePieceAction({ ...meta, path: url.path, requestId: input.requestId ?? null })
}

function Feedback({ state }: { state: PieceReviewState }) {
  if (!state) return null
  return <p role="status" className={`mt-2 text-sm ${state.ok ? 'ev-alert ev-alert--ok' : 'ev-alert ev-alert--danger'}`}>{state.message}</p>
}

/** Sur une pièce du profil encore attendue : « Déposer le fichier reçu ». */
export function ProfilePieceUpload({ companyId, row, requestId }: { companyId: string; row: ChecklistRow; requestId?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<PieceReviewState>(null)
  if (PIECE_INFO[row.kind].perRequest || !TEAM_PROFILE_KINDS.includes(row.kind) || !UPLOADABLE.includes(row.status)) return null

  async function send(file: File) {
    setState(null)
    setBusy(true)
    setState(await sendProfilePiece({ companyId, kind: row.kind, year: row.year, requestId, file }))
    setBusy(false)
    if (input.current) input.current.value = ''
  }

  return (
    <div className="mt-2">
      <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="hidden" aria-label={`Déposer pour le client : ${row.label}`} onChange={e => { const f = e.target.files?.[0]; if (f) send(f) }} />
      <button type="button" disabled={busy} aria-busy={busy} onClick={() => input.current?.click()} className="ev-btn ev-btn--ghost ev-btn--sm">
        {busy ? <><Spinner />Envoi…</> : 'Déposer le fichier reçu'}
      </button>
      <Feedback state={state} />
    </div>
  )
}

/** Une pièce du profil hors de la liste (Kbis, statuts, liasse d'un autre exercice…) qui peut aider le dossier. */
export function OtherProfilePieceUpload({ companyId, requestId }: { companyId: string; requestId?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<PieceKind>('kbis')
  const [year, setYear] = useState(String(latestLiasseYear()))
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<PieceReviewState>(null)

  async function send(file: File) {
    setState(null)
    setBusy(true)
    const result = await sendProfilePiece({ companyId, kind, year: kind === 'liasse' ? Number(year) : null, requestId, file })
    setBusy(false)
    setState(result)
    if (input.current) input.current.value = ''
    if (result?.ok) setOpen(false)
  }

  if (!open) {
    return (
      <div className="px-4 py-3">
        <button type="button" onClick={() => { setOpen(true); setState(null) }} className="ev-btn ev-btn--ghost ev-btn--sm">+ Déposer une pièce reçue</button>
        <Feedback state={state} />
      </div>
    )
  }
  return (
    <div className="px-4 py-3 grid gap-2" data-testid="deposer-piece-recue">
      <p className="text-xs" style={{ color: 'var(--ink-3)' }}>Une pièce que le client nous a déjà envoyée : elle rejoint son profil, validée, et ne lui sera pas demandée.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="ev-label">Pièce</span>
          <select aria-label="Pièce" value={kind} onChange={e => setKind(e.target.value as PieceKind)} className="ev-input">
            {TEAM_PROFILE_KINDS.map(k => <option key={k} value={k}>{PIECE_INFO[k].label}</option>)}
          </select>
        </label>
        {kind === 'liasse' && (
          <label className="block">
            <span className="ev-label">Exercice</span>
            <input value={year} onChange={e => setYear(e.target.value)} inputMode="numeric" maxLength={4} className="ev-input ev-mono" style={{ width: 96 }} />
          </label>
        )}
        <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="hidden" aria-label="Fichier de la pièce reçue" onChange={e => { const f = e.target.files?.[0]; if (f) send(f) }} />
        <button type="button" disabled={busy} aria-busy={busy} onClick={() => input.current?.click()} className="ev-btn ev-btn--primary ev-btn--sm">
          {busy ? <><Spinner />Envoi…</> : 'Choisir le fichier'}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-xs underline" style={{ color: 'var(--ink-3)' }}>Annuler</button>
      </div>
      <Feedback state={state} />
    </div>
  )
}
