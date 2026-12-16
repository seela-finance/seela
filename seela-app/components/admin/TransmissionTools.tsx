'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { createClient } from '@/lib/supabase/client'
import { MAX_DOCUMENT_BYTES } from '@/lib/documents'
import Spinner from '@/components/admin/Spinner'
import {
  addSubmissionAction, attachCreditNoteAction, createLinkAction, creditNoteUploadUrlAction, extendLinkAction, linkMessageAction,
  markSentAction, recordResponseAction, removeSubmissionAction, revokeLinkAction, shareAnalysisAction,
  type LinkMessage, type TransmissionState,
} from '@/app/admin/transmission-actions'

function Feedback({ state }: { state: TransmissionState }) {
  if (!state) return null
  return <p role="status" className={`mt-2 text-sm ${state.ok ? 'ev-alert ev-alert--ok' : 'ev-alert ev-alert--danger'}`}>{state.message}</p>
}

function Modal({ title, kicker, onClose, children }: { title: string; kicker?: string; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    box.current?.querySelector<HTMLElement>('input, textarea, button')?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="ev-scrim" onClick={onClose} />
      <div ref={box} className="ev-modal relative w-full max-w-xl max-h-[92vh] overflow-auto p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            {kicker && <p className="ev-kicker">{kicker}</p>}
            <h3 className="ev-display mt-1" style={{ fontSize: 22 }}>{title}</h3>
          </div>
          <button type="button" onClick={onClose} className="ev-btn ev-btn--ghost ev-btn--sm" aria-label="Fermer">Fermer</button>
        </div>
        {children}
      </div>
    </div>
  )
}

function CopyField({ id, label, value, multiline, onChange }: { id: string; label: string; value: string; multiline?: boolean; onChange?: (v: string) => void }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { (document.getElementById(id) as HTMLInputElement | null)?.select() }
  }
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="ev-label" style={{ marginBottom: 0 }}>{label}</label>
        <button type="button" onClick={copy} className="ev-btn ev-btn--ghost ev-btn--sm">{copied ? 'Copié' : 'Copier'}</button>
      </div>
      {multiline
        ? <textarea id={id} value={value} onChange={e => onChange?.(e.target.value)} className="ev-input mt-1.5" rows={11} style={{ lineHeight: 1.55 }} />
        : <input id={id} value={value} readOnly={!onChange} onChange={e => onChange?.(e.target.value)} className={`ev-input mt-1.5 ${onChange ? '' : 'ev-mono'}`} style={onChange ? undefined : { fontSize: 13 }} />}
    </div>
  )
}

/** Créer ou recopier le lien : lien, objet et message prêts à envoyer depuis votre boîte. */
function LinkDialog({ submissionId, mode, sent, onClose }: { submissionId: string; mode: 'create' | 'show'; sent: boolean; onClose: () => void }) {
  const [data, setData] = useState<LinkMessage | null>(null)
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [state, setState] = useState<TransmissionState>(null)
  const [pending, start] = useTransition()
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    ;(mode === 'create' ? createLinkAction(submissionId) : linkMessageAction(submissionId)).then(r => {
      setData(r)
      if (r.ok) { setSubject(r.subject); setMessage(r.message) }
    })
  }, [mode, submissionId])

  const until = data?.ok ? new Date(data.expiresAt).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
  return (
    <Modal title={mode === 'create' ? 'Lien créé, à envoyer de votre boîte' : 'Lien de partage'} kicker={data?.ok ? [data.leaser, data.contact].filter(Boolean).join(' · ') : undefined} onClose={onClose}>
      {!data && <p className="mt-4 text-sm flex items-center gap-2" style={{ color: 'var(--ink-3)' }}><Spinner />{mode === 'create' ? 'Création du lien…' : 'Préparation du message…'}</p>}
      {data && !data.ok && <Feedback state={{ ok: false, message: data.message }} />}
      {data?.ok && (
        <>
          <p className="text-sm mt-2" style={{ color: 'var(--ink-3)' }}>Valable jusqu’au {until}. Aucun email ne part de la plateforme : copiez le message, envoyez-le, puis notez l’envoi.</p>
          <CopyField id="share-url" label="Lien de partage" value={data.url} />
          <CopyField id="share-subject" label="Objet" value={subject} onChange={setSubject} />
          <CopyField id="share-message" label="Message proposé" value={message} onChange={setMessage} multiline />
          <div className="flex flex-wrap justify-end gap-2 mt-5">
            <a href={data.url} target="_blank" rel="noreferrer" className="ev-btn ev-btn--ghost">Voir la page</a>
            {!sent && (
              <button type="button" disabled={pending} aria-busy={pending} className="ev-btn ev-btn--primary"
                onClick={() => start(async () => { const r = await markSentAction(submissionId); setState(r) })}>
                {pending && <Spinner />}{pending ? 'Enregistrement…' : 'J’ai envoyé le lien'}
              </button>
            )}
          </div>
          <Feedback state={state} />
        </>
      )}
    </Modal>
  )
}

const RESPONSE_CHOICES = [
  { value: 'accepted', label: 'Accord', hint: 'Saisissez ensuite l’offre (loyer, durée, conditions) dans « Offres ».' },
  { value: 'more_info', label: 'Complément demandé', hint: 'Notez la pièce et pourquoi ; demandez-la ensuite au client.' },
  { value: 'refused', label: 'Refus', hint: 'Motif interne, jamais montré au client. Le lien est fermé.' },
] as const

function ResponseDialog({ submissionId, leaser, onClose }: { submissionId: string; leaser: string; onClose: () => void }) {
  const [choice, setChoice] = useState<string>('accepted')
  const [note, setNote] = useState('')
  const [state, setState] = useState<TransmissionState>(null)
  const [pending, start] = useTransition()
  return (
    <Modal title="Noter la réponse" kicker={leaser} onClose={onClose}>
      <fieldset className="mt-4 grid gap-2">
        <legend className="sr-only">Réponse</legend>
        {RESPONSE_CHOICES.map(c => (
          <label key={c.value} className={`ev-card p-3 flex gap-3 cursor-pointer ${choice === c.value ? 'ev-card--selected' : ''}`}>
            <input type="radio" name="response" value={c.value} checked={choice === c.value} onChange={() => setChoice(c.value)} className="mt-1" style={{ accentColor: 'var(--accent)' }} />
            <span><span className="font-medium text-sm">{c.label}</span><span className="block text-xs mt-0.5" style={{ color: 'var(--ink-3)' }}>{c.hint}</span></span>
          </label>
        ))}
      </fieldset>
      <label htmlFor="response-note" className="ev-label mt-4 block">{choice === 'accepted' ? 'Détail (facultatif)' : choice === 'refused' ? 'Motif' : 'Pièce demandée'}</label>
      <textarea id="response-note" value={note} onChange={e => setNote(e.target.value)} rows={3} className="ev-input" />
      <div className="flex justify-end gap-2 mt-4">
        <button type="button" onClick={onClose} className="ev-btn ev-btn--ghost">Annuler</button>
        <button type="button" disabled={pending} aria-busy={pending} className="ev-btn ev-btn--primary"
          onClick={() => start(async () => { const r = await recordResponseAction(submissionId, choice, note); setState(r) })}>
          {pending && <Spinner />}{pending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </div>
      <Feedback state={state} />
    </Modal>
  )
}

function PortalDialog({ submissionId, leaser, onClose }: { submissionId: string; leaser: string; onClose: () => void }) {
  const [ref, setRef] = useState('')
  const [state, setState] = useState<TransmissionState>(null)
  const [pending, start] = useTransition()
  return (
    <Modal title="Noter la saisie dans le portail" kicker={leaser} onClose={onClose}>
      <label htmlFor="portal-ref" className="ev-label mt-4 block">Référence du dossier chez le financeur</label>
      <input id="portal-ref" value={ref} onChange={e => setRef(e.target.value)} className="ev-input" />
      <div className="flex justify-end gap-2 mt-4">
        <button type="button" disabled={pending} aria-busy={pending} className="ev-btn ev-btn--primary"
          onClick={() => start(async () => { const r = await markSentAction(submissionId, ref); setState(r) })}>{pending && <Spinner />}{pending ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
      <Feedback state={state} />
    </Modal>
  )
}

export type RowProps = {
  submissionId: string
  leaser: string
  channel: string
  status: string
  hasActiveLink: boolean
  hasLink: boolean
  shareAnalysis: boolean
  analysisAvailable: boolean
  creditNoteName: string | null
}

/** Actions d'une rangée « financeur » de la fiche dossier. */
export function SubmissionTools(p: RowProps) {
  const [dialog, setDialog] = useState<null | 'create' | 'show' | 'response' | 'portal'>(null)
  const [more, setMore] = useState(false)
  const [state, setState] = useState<TransmissionState>(null)
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const closed = p.status === 'accepted' || p.status === 'refused'
  const run = (key: string, fn: () => Promise<TransmissionState>) => { setBusy(key); setState(null); start(async () => { const r = await fn(); setState(r) }) }
  const label = (key: string, idle: string, doing: string) => (pending && busy === key ? <><Spinner />{doing}</> : idle)

  async function uploadNote(f: File) {
    setState(null)
    if (f.type !== 'application/pdf') { setState({ ok: false, message: 'La note doit être un PDF.' }); return }
    if (f.size > MAX_DOCUMENT_BYTES) { setState({ ok: false, message: 'Fichier trop volumineux (20 Mo max).' }); return }
    setBusy('note')
    start(async () => {
      const url = await creditNoteUploadUrlAction({ submissionId: p.submissionId, fileName: f.name, mimeType: f.type, size: f.size })
      const stored = url.ok ? await createClient().storage.from('documents').uploadToSignedUrl(url.path, url.token, f, { contentType: f.type }) : null
      const r = url.ok && !stored?.error
        ? await attachCreditNoteAction({ submissionId: p.submissionId, path: url.path, fileName: f.name })
        : { ok: false, message: url.ok ? 'Envoi impossible, réessayez.' : url.message }
      setState(r)
      if (file.current) file.current.value = ''
    })
  }

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-2">
        {p.channel === 'portal' ? (
          p.status === 'pending' && <button type="button" className="ev-btn ev-btn--primary ev-btn--sm" onClick={() => setDialog('portal')}>Noter la saisie</button>
        ) : !closed && (
          p.hasActiveLink
            ? <button type="button" className={`ev-btn ${p.status === 'pending' ? 'ev-btn--primary' : 'ev-btn--ghost'} ev-btn--sm`} onClick={() => setDialog('show')}>{p.status === 'pending' ? 'Envoyer le lien' : 'Lien'}</button>
            : <button type="button" className="ev-btn ev-btn--primary ev-btn--sm" onClick={() => setDialog('create')}>{p.hasLink ? 'Nouveau lien' : 'Créer le lien'}</button>
        )}
        {p.status !== 'pending' && !closed && <button type="button" className="ev-btn ev-btn--ghost ev-btn--sm" onClick={() => setDialog('response')}>Noter la réponse</button>}
        {closed && <button type="button" className="ev-btn ev-btn--ghost ev-btn--sm" onClick={() => setDialog('response')}>Modifier la réponse</button>}
        <button type="button" className="text-xs underline" style={{ color: 'var(--ink-3)' }} aria-expanded={more} onClick={() => setMore(m => !m)}>{more ? 'Moins' : 'Plus'}</button>
      </div>

      {/* Ce que voit le financeur en plus des pièces : toujours visible, c'est la valeur du lien */}
      {p.channel === 'link' && !closed && (
        <div className="mt-3 grid gap-3 text-sm">
          {p.channel === 'link' && (
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={p.shareAnalysis} disabled={pending || !p.analysisAvailable} onChange={e => run('analysis', () => shareAnalysisAction(p.submissionId, e.target.checked))} className="mt-1" style={{ accentColor: 'var(--accent)' }} />
              <span>
                Montrer la lecture d’everlease (synthèse, points forts, points de vigilance){pending && busy === 'analysis' && <span className="inline-flex align-middle ml-2"><Spinner /></span>}
                <span className="block text-xs" style={{ color: 'var(--ink-3)' }}>
                  {p.analysisAvailable ? 'Relisez-la avant : elle s’affiche telle quelle sur le lien.' : 'Aucune analyse sur ce dossier.'}
                </span>
              </span>
            </label>
          )}
          {p.channel === 'link' && (
            <div className="flex flex-wrap items-center gap-2">
              <input ref={file} type="file" accept="application/pdf" className="hidden" aria-label="Joindre la note de crédit" onChange={e => { const f = e.target.files?.[0]; if (f) uploadNote(f) }} />
              <button type="button" disabled={pending} aria-busy={pending && busy === 'note'} className="ev-btn ev-btn--ghost ev-btn--sm" onClick={() => file.current?.click()}>{label('note', p.creditNoteName ? 'Remplacer la note de crédit' : 'Joindre la note de crédit (PDF)', 'Envoi de la note…')}</button>
              {p.creditNoteName && <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{p.creditNoteName}</span>}
            </div>
          )}
        </div>
      )}
      {more && (
        <div className="mt-3 grid gap-3 text-sm">
          <div className="flex flex-wrap gap-2">
            {p.hasLink && !closed && <button type="button" disabled={pending} className="ev-btn ev-btn--ghost ev-btn--sm" aria-busy={pending && busy === 'extend'} onClick={() => run('extend', () => extendLinkAction(p.submissionId))}>{label('extend', 'Prolonger le lien', 'Prolongation…')}</button>}
            {p.hasActiveLink && <button type="button" disabled={pending} className="ev-btn ev-btn--ghost ev-btn--sm" aria-busy={pending && busy === 'revoke'} onClick={() => run('revoke', () => revokeLinkAction(p.submissionId))}>{label('revoke', 'Révoquer le lien', 'Révocation…')}</button>}
            {p.hasActiveLink && <button type="button" disabled={pending} className="ev-btn ev-btn--ghost ev-btn--sm" onClick={() => setDialog('create')}>Remplacer par un nouveau lien</button>}
            {p.status === 'pending' && <button type="button" disabled={pending} className="ev-btn ev-btn--ghost ev-btn--sm" aria-busy={pending && busy === 'remove'} onClick={() => run('remove', () => removeSubmissionAction(p.submissionId))}>{label('remove', 'Retirer ce financeur', 'Retrait…')}</button>}
          </div>
        </div>
      )}
      <Feedback state={state} />

      {(dialog === 'create' || dialog === 'show') && <LinkDialog submissionId={p.submissionId} mode={dialog} sent={dialog === 'show' && p.status !== 'pending'} onClose={() => setDialog(null)} />}
      {dialog === 'response' && <ResponseDialog submissionId={p.submissionId} leaser={p.leaser} onClose={() => setDialog(null)} />}
      {dialog === 'portal' && <PortalDialog submissionId={p.submissionId} leaser={p.leaser} onClose={() => setDialog(null)} />}
    </div>
  )
}

/** Ajouter un financeur au dossier. */
export function AddLeaserForm({ requestId, leasers }: { requestId: string; leasers: { id: string; name: string; hint: string }[] }) {
  const [leaserId, setLeaserId] = useState(leasers[0]?.id ?? '')
  const [state, setState] = useState<TransmissionState>(null)
  const [pending, start] = useTransition()
  if (leasers.length === 0) return <p className="text-xs" style={{ color: 'var(--ink-3)' }}>Tous les financeurs actifs sont déjà sur ce dossier.</p>
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <select value={leaserId} onChange={e => setLeaserId(e.target.value)} className="ev-input" style={{ maxWidth: 320 }} aria-label="Financeur à ajouter">
          {leasers.map(l => <option key={l.id} value={l.id}>{l.name}{l.hint ? ` · ${l.hint}` : ''}</option>)}
        </select>
        <button type="button" disabled={pending || !leaserId} aria-busy={pending} className="ev-btn ev-btn--ghost ev-btn--sm"
          onClick={() => { setState(null); start(async () => { const r = await addSubmissionAction(requestId, leaserId); setState(r) }) }}>
          {pending ? <><Spinner />Ajout…</> : '+ Ajouter ce financeur'}
        </button>
      </div>
      <Feedback state={state} />
    </div>
  )
}
