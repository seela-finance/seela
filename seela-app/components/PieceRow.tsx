'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES } from '@/lib/documents'
import { MINUTES_PER_PIECE, PIECE_STATUS_LABEL, pieceFolder, type ChecklistRow } from '@/lib/pieces'
import { markFinancialDocsUploaded } from '@/app/app/onboarding/actions'
import { registerPieceAction, removePieceAction } from '@/app/app/compte/actions'

const TAG: Record<ChecklistRow['status'], string> = {
  a_deposer: 'ev-tag',
  a_mettre_a_jour: 'ev-tag',
  en_verification: 'ev-tag ev-tag--accent',
  validee: 'ev-tag ev-tag--ok',
  refusee: 'ev-tag ev-tag--danger',
  dispensee: 'ev-tag',
}

const fmtDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' })

/**
 * Une pièce : son état, le dépôt (bucket privé, dossier de la société) et le retrait tant qu'elle n'est pas validée.
 * `todo` : la ligne de « À faire » (pourquoi on la demande, combien de temps) ; `bonus` : la même, facultative. `status` : la ligne d'un bloc du profil,
 * qui montre l'état ; on y redépose seulement quand Claude a signalé un problème. `full` : état et dépôt (contrat).
 */
export default function PieceRow({ row, companyId, mode = 'full' }: { row: ChecklistRow; companyId: string; mode?: 'todo' | 'bonus' | 'status' | 'full' }) {
  // « Pour renforcer votre dossier » : même ligne que « À faire », avec un bouton secondaire (rien n'y est obligatoire)
  const todo = mode === 'todo' || mode === 'bonus'
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Une lecture de Claude qui signale un problème : le client peut redéposer sans attendre l'équipe
  const canUpload = todo || !!row.notice || (mode === 'full' && (row.status === 'a_deposer' || row.status === 'refusee' || row.status === 'a_mettre_a_jour'))
  const canRemove = row.doc && (row.status === 'en_verification' || row.status === 'refusee')

  async function upload(file: File) {
    setError(null)
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) { setError('Format non supporté : PDF, JPG ou PNG.'); return }
    if (file.size > MAX_DOCUMENT_BYTES) { setError('Fichier trop volumineux (20 Mo max).'); return }
    setBusy(true)
    try {
      const supabase = createClient()
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
      const path = `${pieceFolder(companyId)}${row.kind}-${Date.now()}-${safeName}`
      const { error: upErr } = await supabase.storage.from('documents').upload(path, file, { contentType: file.type })
      if (upErr) throw new Error('Envoi impossible, réessayez.')
      const res = await registerPieceAction({ kind: row.kind, year: row.year, path, fileName: file.name, mimeType: file.type, size: file.size, requestPieceId: row.requestPieceId ?? null })
      if (!res.ok) throw new Error(res.message)
      // Liasse : même chaîne qu'à l'onboarding, le score se met à jour (sans bloquer si ça échoue)
      if (row.kind === 'liasse') {
        try {
          const { data: { publicUrl } } = supabase.storage.from('documents').getPublicUrl(path)
          const analyzed = await fetch('/api/analyze-bilan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ documentUrl: publicUrl, mimeType: file.type }) })
          if (analyzed.ok) {
            const bilan = await analyzed.json()
            await fetch('/api/score-seela', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bilan) })
          }
          await markFinancialDocsUploaded()
        } catch {
          // Le dépôt est fait : le score sera recalculé plus tard
        }
      }
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible, réessayez.')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  async function remove() {
    if (!row.doc || !window.confirm('Retirer cette pièce ?')) return
    setBusy(true)
    const res = await removePieceAction(row.doc.id)
    setBusy(false)
    if (!res.ok) { setError(res.message); return }
    router.refresh()
  }

  const detail = row.status === 'refusee' && row.doc?.review_note
    ? null
    : row.status === 'a_mettre_a_jour' && row.validUntil
      ? `Expirée le ${fmtDate(row.validUntil)} : ${row.hint.toLowerCase()} est demandé${row.kind === 'releves' ? 's' : ''}.`
      : row.doc?.file_name && row.status !== 'dispensee'
        ? [row.doc.file_name, row.validUntil ? `valable jusqu'au ${fmtDate(row.validUntil)}` : row.status === 'en_verification' && row.doc.ai_check?.summary && !row.notice ? `lue : ${row.doc.ai_check.summary}` : null].filter(Boolean).join(' · ')
        : row.hint
  const label = todo && row.status === 'refusee' && row.doc?.review_note ? `${row.label} : ${row.doc.review_note.replace(/\.$/, '')}` : row.label

  return (
    <li className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium" style={{ color: 'var(--ink)' }}>{todo ? label : row.label}</p>
        <p className="text-xs mt-0.5" style={{ color: 'var(--ink-3)', lineHeight: 1.5 }}>{todo ? row.why : detail}</p>
        {!todo && row.status === 'refusee' && row.doc?.review_note && (
          <p className="text-xs mt-1" style={{ color: 'var(--danger)' }}>Motif : {row.doc.review_note}</p>
        )}
        {row.notice && <p className="text-xs mt-1" style={{ color: 'var(--danger)' }}>{row.notice}</p>}
        {busy && <p role="status" className="text-xs mt-1" style={{ color: 'var(--ink-2)' }}>Envoi et lecture du fichier…</p>}
        {error && <p role="alert" className="text-xs mt-1" style={{ color: 'var(--danger)' }}>{error}</p>}
      </div>
      {todo
        ? <span className="ev-mono text-xs shrink-0 hidden sm:inline" style={{ color: 'var(--ink-3)' }}>{MINUTES_PER_PIECE} min</span>
        : !canUpload && <span className={`${TAG[row.status]} shrink-0 self-start sm:self-auto`}><span className="ev-tag__dot" />{PIECE_STATUS_LABEL[row.status]}</span>}
      <div className="flex items-center gap-2 shrink-0">
        {canUpload && (
          <>
            {!todo && <span className={`${TAG[row.status]} shrink-0`}><span className="ev-tag__dot" />{PIECE_STATUS_LABEL[row.status]}</span>}
            <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="hidden" aria-label={`Déposer : ${row.label}`} onChange={e => { const f = e.target.files?.[0]; if (f) upload(f) }} />
            <button type="button" disabled={busy} onClick={() => input.current?.click()} className={`ev-btn ${mode === 'todo' ? 'ev-btn--primary' : 'ev-btn--ghost'} ev-btn--sm`}>
              {busy ? 'Envoi…' : row.status === 'a_deposer' ? 'Déposer' : 'Redéposer'}
            </button>
          </>
        )}
        {canRemove && !todo && (
          <button type="button" disabled={busy} onClick={remove} className="text-xs font-medium underline" style={{ color: 'var(--ink-2)' }}>Retirer</button>
        )}
      </div>
    </li>
  )
}
