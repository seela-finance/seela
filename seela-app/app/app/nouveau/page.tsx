'use client'
import { track } from '@/lib/track'

import { Suspense, useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import TopActions from '@/components/TopActions'
import { MAX_DOCUMENT_BYTES, MAX_IMAGE_BYTES } from '@/lib/documents'
import { RS, requestDestination } from '@/lib/status'
import { equipmentOf } from '@/lib/matching-rules'
import { FALLBACK_DURATIONS, type EstimateOption } from '@/lib/estimates'
import ClientCompanyPicker, { type PickedCompany } from '@/components/ClientCompanyPicker'
import type { DetectedClient } from '@/lib/draft-workflow'
import { CONSENT_TEXT } from '@/lib/transmission-text'

// ─── Types ────────────────────────────────────────────────────────────────────

interface LineItem {
  id: string
  description: string | null
  quantity: number | null
  unit_price: number | null
  total_price: number | null
  category?: string | null
  equipment_family?: string | null
  equipment_type?: string | null
  selected?: boolean
  /** Devis de la ligne (plusieurs devis par dossier) */
  quote_id?: string | null
}

/** Devis ajouté au dossier, après le premier (plusieurs devis par dossier). */
interface QuoteRow {
  id: string
  position: number
  created_at: string
  supplier_name: string | null
  document_number: string | null
  document_date: string | null
}

interface DocumentMeta {
  supplier_name: string | null
  supplier_address: string | null
  supplier_siren: string | null
  document_number: string | null
  document_date: string | null
}

type Duration = number
type Periodicite = 'mensuelle' | 'trimestrielle' | 'annuelle'

// ─── Constants ───────────────────────────────────────────────────────────────

const STEP_LABELS = [
  'Document',
  'Équipements',
  'Configuration',
  'Confirmation',
]

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(n: number) {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function ProgressBar({ step, total }: { step: number; total: number }) {
  return (
    <div className="mb-10">
      <div className="relative flex items-start justify-between">
        {/* Background line */}
        <div className="absolute left-3.5 right-3.5 top-3.5 h-px" style={{ background: 'var(--line)', zIndex: 0 }} />
        {/* Progress line */}
        <div
          className="absolute top-3.5 h-px transition-all duration-500"
          style={{
            background: 'var(--accent)',
            left: '14px',
            width: `calc(${((step - 1) / (total - 1)) * 100}% - 28px * ${(step - 1) / (total - 1)})`,
            zIndex: 1,
          }}
        />
        {STEP_LABELS.map((label, i) => {
          const done = i + 1 < step
          const active = i + 1 === step
          return (
            <div key={i} className="relative flex flex-col items-center gap-2" style={{ zIndex: 2, flex: 1 }}>
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-all"
                style={{
                  background: active ? 'var(--accent)' : done ? 'var(--ink)' : 'var(--surface)',
                  color: done || active ? '#fff' : 'var(--ink-3)',
                  border: !done && !active ? '1px solid var(--line-strong)' : 'none',
                }}
              >
                {done ? (
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : i + 1}
              </div>
              <span
                className="text-xs hidden sm:block text-center"
                style={{ color: active ? 'var(--ink)' : 'var(--ink-3)', fontWeight: active ? 500 : 400 }}
              >
                {label}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function NavButtons({
  onBack,
  onNext,
  nextLabel = 'Continuer',
  loading = false,
  disabled = false,
  hideBack = false,
}: {
  onBack?: () => void
  onNext?: () => void
  nextLabel?: string
  loading?: boolean
  disabled?: boolean
  hideBack?: boolean
}) {
  return (
    <div className="flex items-center justify-between mt-8 pt-6 border-t" style={{ borderColor: 'var(--line)' }}>
      {!hideBack && onBack ? (
        <button onClick={onBack} className="ev-btn ev-btn--ghost">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Retour
        </button>
      ) : <div />}
      {onNext && (
        <button
          onClick={onNext}
          disabled={disabled || loading}
          className="ev-btn ev-btn--primary"
        >
          {loading ? 'Chargement…' : nextLabel}
          {!loading && (
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M3 7h8M7 3l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </button>
      )}
    </div>
  )
}

// ─── Step 1: Upload ───────────────────────────────────────────────────────────

/** Chemin de dépôt d'un fichier du client, sous son dossier. */
function uploadPath(userId: string, name: string) {
  return `${userId}/${Date.now()}.${name.split('.').pop()}`
}

/** Fichier refusé avant l'envoi : format ou taille (mêmes règles qu'à l'étape « Document »). */
function fileProblem(f: File): string | null {
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(f.type)) return 'Format non supporté. Utilisez PDF, JPG ou PNG.'
  if (f.size > MAX_DOCUMENT_BYTES) return 'Le fichier est trop volumineux (20 Mo maximum).'
  if (f.type !== 'application/pdf' && f.size > MAX_IMAGE_BYTES) return 'Image trop volumineuse (5 Mo maximum) : envoyez un PDF ou une image plus légère.'
  return null
}

function Step1Upload({
  requestId,
  hasDocument,
  initialType,
  onNext,
}: {
  requestId: string
  hasDocument: boolean
  initialType: 'devis' | 'facture'
  /** `replaced` : nouveau document, les lignes déjà extraites ne valent plus. */
  onNext: (data: { documentType: 'devis' | 'facture'; requestId: string; replaced: boolean }) => void
}) {
  const supabase = createClient()
  const [documentType, setDocumentType] = useState<'devis' | 'facture'>(initialType)
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  function handleFile(f: File) {
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(f.type)) {
      setError('Format non supporté. Utilisez PDF, JPG ou PNG.')
      return
    }
    if (f.size > MAX_DOCUMENT_BYTES) {
      setError('Le fichier est trop volumineux (20 Mo maximum).')
      return
    }
    if (f.type !== 'application/pdf' && f.size > MAX_IMAGE_BYTES) {
      setError('Image trop volumineuse (5 Mo maximum) : envoyez un PDF ou une image plus légère.')
      return
    }
    setFile(f)
    setError(null)
  }

  async function handleUpload() {
    // Sans nouveau fichier : on garde le document déjà déposé et ses lignes
    if (!file) {
      onNext({ documentType, requestId, replaced: false })
      return
    }
    setUploading(true)
    setError(null)

    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Non authentifié')

      const ext = file.name.split('.').pop()
      const path = `${user.id}/${Date.now()}.${ext}`
      const { error: uploadErr } = await supabase.storage.from('documents').upload(path, file)
      if (uploadErr) throw uploadErr

      const { data: { publicUrl } } = supabase.storage.from('documents').getPublicUrl(path)

      if (requestId) {
        // Même brouillon : le serveur remplace le document et retire l'ancien fichier
        const res = await fetch(`/api/requests/${requestId}/draft`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ documentUrl: publicUrl, documentType }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          await supabase.storage.from('documents').remove([path])
          throw new Error(data.error ?? 'Le document n\'a pas pu être remplacé.')
        }
        onNext({ documentType, requestId, replaced: true })
        return
      }

      const { data: req, error: insertErr } = await supabase
        .from('financing_requests')
        .insert({ user_id: user.id, document_url: publicUrl, document_type: documentType, status: RS.draft })
        .select('id')
        .single()
      if (insertErr) {
        await supabase.storage.from('documents').remove([path])
        throw insertErr
      }

      onNext({ documentType, requestId: req.id, replaced: true })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'upload')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div>
      {/* Assistant label */}
      <div className="flex items-center gap-1.5 mb-5">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M7 1l1.5 4H13l-3.5 2.5L11 12 7 9.5 3 12l1.5-4.5L1 5h4.5L7 1Z" fill="var(--ink-3)" />
        </svg>
        <span className="ev-kicker">Assistant everlease</span>
      </div>

      <h2 className="ev-display" style={{ fontSize: 28, color: 'var(--ink)', marginBottom: 10 }}>
        Démarrez un nouveau financement.
      </h2>
      <p style={{ fontSize: 15, color: 'var(--ink-3)', lineHeight: 1.6, marginBottom: 28 }}>
        Déposez un devis ou une facture. everlease en extrait les lignes financables,
        vous pose quelques questions, puis présente votre dossier à des financeurs adaptés.
      </p>

      {/* Type selector */}
      <div className="mb-2">
        <p className="ev-kicker mb-2">
          Type de document
        </p>
        <div className="inline-flex p-1 rounded-full gap-1" style={{ background: 'var(--raised)' }}>
          {([
            { key: 'devis', label: 'Devis — matériel à acheter' },
            { key: 'facture', label: 'Facture — déjà acheté (lease-back)' },
          ] as const).map((t) => (
            <button
              key={t.key}
              onClick={() => setDocumentType(t.key)}
              className="px-4 py-2 rounded-full text-sm font-medium transition-all"
              style={{
                background: documentType === t.key ? 'var(--ink)' : 'transparent',
                color: documentType === t.key ? '#fff' : 'var(--ink-3)',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Drop zone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) handleFile(f) }}
        onClick={() => fileRef.current?.click()}
        className={`ev-card ev-card--dashed ${dragging || file ? 'ev-card--selected' : ''} mt-5 text-center cursor-pointer transition-all`}
        style={{
          padding: '48px 24px',
          background: dragging ? 'var(--accent-soft)' : file ? 'var(--accent-soft)' : 'var(--paper)',
        }}
      >
        <input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f) }} />
        {file ? (
          <div className="flex flex-col items-center gap-2">
            <div className="w-12 h-12 rounded-full flex items-center justify-center mb-1" style={{ background: 'var(--surface)' }}>
              <svg width="22" height="22" viewBox="0 0 28 28" fill="none">
                <path d="M7 4h10l6 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6a2 2 0 012-2Z" stroke="var(--accent)" strokeWidth="1.5" />
                <path d="M17 4v6h6M10 14l3 3 5-5" stroke="var(--accent)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <p className="font-medium text-sm" style={{ color: 'var(--ink)' }}>{file.name}</p>
            <p className="text-xs" style={{ color: 'var(--ink-3)' }}>{(file.size / 1024 / 1024).toFixed(1)} Mo · Prêt à analyser</p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <div className="w-12 h-12 rounded-full flex items-center justify-center mb-1" style={{ background: 'var(--raised)' }}>
              <svg width="22" height="22" viewBox="0 0 28 28" fill="none">
                <path d="M14 18V6M9 11l5-5 5 5" stroke="var(--ink-3)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M4 20v2a2 2 0 002 2h16a2 2 0 002-2v-2" stroke="var(--ink-3)" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </div>
            <p className="text-sm font-medium" style={{ color: 'var(--ink)' }}>
              {hasDocument ? 'Glissez un autre document pour remplacer le vôtre' : 'Glissez votre devis ici'}
            </p>
            <p className="text-xs" style={{ color: 'var(--ink-3)' }}>
              ou cliquez pour parcourir : PDF jusqu&apos;à 20 Mo, JPG ou PNG jusqu&apos;à 5 Mo
            </p>
            <div className="flex items-center gap-2 mt-1" onClick={e => e.stopPropagation()}>
              <button
                onClick={() => fileRef.current?.click()}
                className="ev-btn ev-btn--ghost ev-btn--sm"
                style={{ background: 'var(--surface)' }}
              >
                <svg width="13" height="13" viewBox="0 0 14 14" fill="none">
                  <path d="M7 9V2M4 5l3-3 3 3M1 11v1a1 1 0 001 1h10a1 1 0 001-1v-1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Parcourir
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Security badges */}
      <div className="flex items-center gap-1.5 mt-4 flex-wrap">
        {[
          { label: 'Aucune carte ni RIB demandé', lock: true },
          { label: 'Devis ou facture, PDF ou image' },
        ].map((b, i) => (
          <span key={b.label} className="flex items-center gap-1" style={{ color: 'var(--ink-3)', fontSize: 12 }}>
            {i > 0 && <span style={{ color: 'var(--line-strong)' }}>·</span>}
            {b.lock ? (
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                <rect x="2" y="5" width="8" height="6" rx="1" stroke="currentColor" strokeWidth="1.2" />
                <path d="M4 5V3.5a2 2 0 114 0V5" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            ) : (
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                <path d="M2 6l3 3 5-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            <span>{b.label}</span>
          </span>
        ))}
      </div>

      {error && (
        <div className="ev-alert ev-alert--danger mt-4">
          {error}
        </div>
      )}

      <NavButtons
        hideBack
        onNext={handleUpload}
        nextLabel={file || !hasDocument ? 'Analyser le document' : 'Garder ce document'}
        loading={uploading}
        disabled={!file && !hasDocument}
      />
    </div>
  )
}

// ─── Step 2: AI Analysis ──────────────────────────────────────────────────────

type DocumentType = 'devis' | 'facture'

const EMPTY_META: DocumentMeta = { supplier_name: null, supplier_address: null, supplier_siren: null, document_number: null, document_date: null }

function Step2Lines({
  requestId,
  initial,
  documentType,
  onDocumentTypeChange,
  onBack,
  onNext,
}: {
  requestId: string
  /** Lignes déjà chargées (retour depuis une autre étape) : ni lecture ni analyse. */
  initial: { items: LineItem[]; selected: string[]; meta: DocumentMeta; client: DetectedClient | null } | null
  documentType: DocumentType
  onDocumentTypeChange: (t: DocumentType) => void
  onBack: (items: LineItem[], selected: string[], meta: DocumentMeta, client: DetectedClient | null) => void
  onNext: (items: LineItem[], selected: string[], meta: DocumentMeta, client: DetectedClient | null) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [analyzing, setAnalyzing] = useState(!initial)
  const [items, setItems] = useState<LineItem[]>(initial?.items ?? [])
  const [selected, setSelected] = useState<Set<string>>(new Set(initial?.selected ?? []))
  const [error, setError] = useState<string | null>(null)
  // Type lu sur le document par l'IA : s'il contredit le choix de l'étape 1, on le signale
  const [detectedType, setDetectedType] = useState<DocumentType | null>(null)
  const analyzed = useRef(!!initial)

  const [meta, setMeta] = useState<DocumentMeta>(initial?.meta ?? EMPTY_META)
  // Client final lu sur le devis (parcours distributeur), pour pré-remplir l'étape « Votre client »
  const [detectedClient, setDetectedClient] = useState<DetectedClient | null>(initial?.client ?? null)
  const [quotes, setQuotes] = useState<QuoteRow[]>([])
  const [quoteBusy, setQuoteBusy] = useState<string | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const quoteInput = useRef<HTMLInputElement>(null)

  // Devis du dossier : avant la migration, la table n'existe pas et le dossier n'a qu'un devis
  const loadQuotes = useCallback(async () => {
    const { data, error: quotesErr } = await supabase.from('request_quotes')
      .select('id, position, created_at, supplier_name, document_number, document_date').eq('request_id', requestId)
    if (!quotesErr) setQuotes((data ?? []) as QuoteRow[])
  }, [requestId, supabase])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadQuotes() }, [loadQuotes])

  const analyze = useCallback(async () => {
    if (analyzed.current) return
    analyzed.current = true
    try {
      // Lignes déjà enregistrées (reprise d'un brouillon) : aucun appel à l'IA
      const [{ data: existing }, { data: request }] = await Promise.all([
        supabase.from('line_items').select('*').eq('request_id', requestId),
        supabase.from('financing_requests').select('supplier_name, supplier_address, supplier_siren, document_number, document_date').eq('id', requestId).single(),
      ])

      if (existing && existing.length > 0) {
        setItems(existing as LineItem[])
        setSelected(new Set((existing as LineItem[]).filter(i => i.selected).map(i => i.id)))
        if (request) setMeta(request as DocumentMeta)
        // Client lu sur le devis (colonne à part, migration 20261118170000) : facultatif pour reprendre
        const { data: detected } = await supabase.from('financing_requests').select('detected_client').eq('id', requestId).maybeSingle()
        setDetectedClient(((detected as { detected_client?: DetectedClient | null } | null)?.detected_client) ?? null)
        return
      }

      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Analyse échouée')

      setMeta(data.meta ?? EMPTY_META)
      setDetectedClient(data.client ?? null)
      if (data.document_kind === 'devis' || data.document_kind === 'facture') setDetectedType(data.document_kind)

      const lines: LineItem[] = data.items ?? []
      setItems(lines)
      setSelected(new Set(lines.filter(i => i.selected).map(i => i.id)))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'analyse")
    } finally {
      setAnalyzing(false)
    }
  }, [requestId, supabase])

  // TODO(backlog): refacto du chargement au montage (setState synchrone dans l'effet)
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { analyze() }, [analyze])

  function toggle(id: string) {
    setSelected(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const total = items
    .filter(i => selected.has(i.id))
    .reduce((s, i) => s + (i.total_price ?? 0), 0)

  // Plusieurs devis : le premier est celui de l'étape « Document », les suivants s'ajoutent ici
  const sortedQuotes = [...quotes].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
  const primaryId = sortedQuotes[0]?.id ?? null
  const extraQuotes = sortedQuotes.slice(1)
  const extraIds = new Set(extraQuotes.map(q => q.id))
  const mainItems = items.filter(i => !i.quote_id || !extraIds.has(i.quote_id))

  async function addQuote(file: File) {
    const problem = fileProblem(file)
    if (problem) { setQuoteError(problem); return }
    setQuoteBusy('adding')
    setQuoteError(null)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Non authentifié')
      const path = uploadPath(user.id, file.name)
      const { error: uploadErr } = await supabase.storage.from('documents').upload(path, file)
      if (uploadErr) throw uploadErr
      const { data: { publicUrl } } = supabase.storage.from('documents').getPublicUrl(path)
      const res = await fetch(`/api/requests/${requestId}/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentUrl: publicUrl }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Le devis n’a pas pu être ajouté.')
      const added: LineItem[] = data.items ?? []
      await loadQuotes()
      setItems(prev => [...prev.map(i => (i.quote_id ? i : { ...i, quote_id: primaryId })), ...added])
      setSelected(prev => new Set([...prev, ...added.filter(i => i.selected).map(i => i.id)]))
    } catch (err: unknown) {
      setQuoteError(err instanceof Error ? err.message : 'Le devis n’a pas pu être ajouté.')
    } finally {
      setQuoteBusy(null)
    }
  }

  async function removeQuote(quoteId: string) {
    setQuoteBusy(quoteId)
    setQuoteError(null)
    try {
      const res = await fetch(`/api/requests/${requestId}/quotes/${quoteId}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Le devis n’a pas pu être retiré.')
      const gone = new Set(items.filter(i => i.quote_id === quoteId).map(i => i.id))
      setItems(prev => prev.filter(i => !gone.has(i.id)))
      setSelected(prev => new Set([...prev].filter(id => !gone.has(id))))
      setQuotes(prev => prev.filter(q => q.id !== quoteId))
    } catch (err: unknown) {
      setQuoteError(err instanceof Error ? err.message : 'Le devis n’a pas pu être retiré.')
    } finally {
      setQuoteBusy(null)
    }
  }

  function lineTable(list: LineItem[]) {
    return (
      <div className="ev-card overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b" style={{ background: 'var(--raised)', borderColor: 'var(--line)' }}>
              <th className="px-4 py-3 w-10"></th>
              {/* Sur mobile : description et total, l'essentiel pour choisir */}
              {[['Description', ''], ['Qté', 'hidden sm:table-cell'], ['Prix unit. HT', 'hidden sm:table-cell'], ['Total HT', 'whitespace-nowrap']].map(([h, cls]) => (
                <th key={h} className={`px-4 py-3 text-left text-xs font-semibold ${cls}`} style={{ color: 'var(--ink-3)' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((item, i) => (
              <tr
                key={item.id}
                className="border-b last:border-0 cursor-pointer transition-colors hover:bg-[var(--paper)]"
                style={{ borderColor: 'var(--line)', background: i % 2 === 0 ? '#fff' : 'var(--paper)' }}
                onClick={() => toggle(item.id)}
              >
                <td className="px-4 py-3.5">
                  <input
                    type="checkbox"
                    checked={selected.has(item.id)}
                    onChange={() => toggle(item.id)}
                    className="w-4 h-4 rounded"
                    style={{ accentColor: 'var(--accent)' }}
                    onClick={e => e.stopPropagation()}
                  />
                </td>
                <td className="px-4 py-3.5">
                  <div className="text-sm" style={{ color: 'var(--ink)' }}>{item.description ?? '—'}</div>
                  {item.category && (
                    <span className="ev-tag mt-1">
                      {item.category}
                    </span>
                  )}
                </td>
                <td className="hidden sm:table-cell px-4 py-3.5 text-sm ev-mono" style={{ color: 'var(--ink)' }}>{item.quantity ?? '—'}</td>
                <td className="hidden sm:table-cell px-4 py-3.5 text-sm ev-mono" style={{ color: 'var(--ink)' }}>
                  {item.unit_price != null ? fmt(item.unit_price) : '—'}
                </td>
                <td className="px-4 py-3.5 text-sm font-medium ev-mono whitespace-nowrap" style={{ color: 'var(--ink)' }}>
                  {item.total_price != null ? fmt(item.total_price) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    )
  }


  return (
    <div>
      <h2 className="ev-display text-xl mb-1" style={{ color: 'var(--ink)' }}>
        Lignes à financer
      </h2>
      <p className="text-sm mb-8" style={{ color: 'var(--ink-3)' }}>
        Sélectionnez les équipements que vous souhaitez financer
      </p>

      {/* Devis = leasing de matériel neuf, facture = lease-back : un mauvais choix fausse les offres */}
      {!analyzing && detectedType && detectedType !== documentType && (
        <div role="alert" className="ev-alert ev-alert--warning mb-6">
          <p>
            Ce document ressemble à {detectedType === 'facture' ? 'une facture' : 'un devis'}, alors que vous avez indiqué {documentType === 'facture' ? 'une facture' : 'un devis'}.
            {' '}{detectedType === 'facture'
              ? 'Un matériel déjà acheté se finance en lease-back.'
              : 'Un matériel pas encore acheté se finance en leasing.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onDocumentTypeChange(detectedType)}
              className="ev-btn ev-btn--primary ev-btn--sm"
            >
              C&apos;est {detectedType === 'facture' ? 'une facture' : 'un devis'}
            </button>
            <button
              type="button"
              onClick={() => setDetectedType(null)}
              className="ev-btn ev-btn--ghost ev-btn--sm"
            >
              Non, c&apos;est bien {documentType === 'facture' ? 'une facture' : 'un devis'}
            </button>
          </div>
        </div>
      )}

      {analyzing ? (
        <div className="py-16 flex flex-col items-center gap-4">
          <div className="w-8 h-8 rounded-full border-2 animate-spin" style={{ borderColor: 'var(--line)', borderTopColor: 'var(--accent)' }} />
          <p className="text-sm" style={{ color: 'var(--ink-3)' }}>Analyse IA en cours…</p>
        </div>
      ) : error ? (
        <div>
          <div className="ev-alert ev-alert--danger mb-4">{error}</div>
          <button onClick={() => { analyzed.current = false; setAnalyzing(true); setError(null); analyze() }} className="ev-btn ev-btn--ghost ev-btn--sm">
            Réessayer
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="ev-alert ev-alert--warning">
          Aucun équipement à financer n&apos;a été trouvé dans ce document. Revenez en arrière pour en déposer un autre.
        </div>
      ) : (
        <>
          {(meta.supplier_name || meta.document_number) && (
            <div className="ev-card ev-card--paper flex items-start gap-4 px-5 py-4 mb-4">
              <div className="w-8 h-8 rounded-md flex items-center justify-center shrink-0" style={{ background: 'var(--raised)' }}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                  <path d="M4 2h6l4 4v8a1 1 0 01-1 1H4a1 1 0 01-1-1V3a1 1 0 011-1Z" stroke="var(--ink-3)" strokeWidth="1.3" strokeLinejoin="round" />
                  <path d="M10 2v4h4" stroke="var(--ink-3)" strokeWidth="1.3" strokeLinejoin="round" />
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                {meta.supplier_name && (
                  <p className="text-sm font-medium" style={{ color: 'var(--ink)' }}>{meta.supplier_name}</p>
                )}
                <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-0.5">
                  {meta.document_number && (
                    <span className="text-xs ev-mono" style={{ color: 'var(--ink-3)' }}>N° {meta.document_number}</span>
                  )}
                  {meta.document_date && (
                    <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{meta.document_date}</span>
                  )}
                  {meta.supplier_siren && (
                    <span className="text-xs ev-mono" style={{ color: 'var(--ink-3)' }}>SIREN {meta.supplier_siren}</span>
                  )}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs mb-0.5" style={{ color: 'var(--ink-3)' }}>Montant total</p>
                <p className="text-sm font-semibold ev-mono" style={{ color: 'var(--ink)' }}>
                  {fmt(mainItems.reduce((s, i) => s + (i.total_price ?? 0), 0))}
                </p>
              </div>
            </div>
          )}

          {lineTable(mainItems)}

          {extraQuotes.map((q, i) => (
            <section key={q.id} className="mt-8" aria-label={`Devis ${i + 2}`}>
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="min-w-0">
                  <p className="ev-kicker mb-1">Devis {i + 2}</p>
                  <p className="text-sm font-medium" style={{ color: 'var(--ink)' }}>{q.supplier_name ?? 'Fournisseur non lu'}</p>
                  <p className="text-xs ev-mono" style={{ color: 'var(--ink-3)' }}>
                    {[q.document_number && `N° ${q.document_number}`, q.document_date].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <button type="button" onClick={() => removeQuote(q.id)} disabled={!!quoteBusy} className="text-xs underline shrink-0" style={{ color: 'var(--ink-3)' }}>
                  {quoteBusy === q.id ? 'Retrait…' : 'Retirer ce devis'}
                </button>
              </div>
              {lineTable(items.filter(it => it.quote_id === q.id))}
            </section>
          ))}

          <div className="mt-6">
            <input ref={quoteInput} type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" aria-label="Fichier du devis à ajouter" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) addQuote(f) }} />
            {quoteBusy === 'adding' ? (
              <p role="status" aria-busy="true" className="text-sm flex items-center gap-2" style={{ color: 'var(--ink-3)' }}>
                <span className="ev-spinner" aria-hidden="true" />Claude lit le devis (environ 20 secondes)…
              </p>
            ) : (
              <button type="button" onClick={() => quoteInput.current?.click()} disabled={!!quoteBusy} className="ev-btn ev-btn--ghost ev-btn--sm">
                + Ajouter un autre devis
              </button>
            )}
            <p className="text-xs mt-2" style={{ color: 'var(--ink-3)' }}>
              Plusieurs fournisseurs pour le même projet ? Ajoutez leurs devis : un seul dossier part au financeur.
            </p>
            {quoteError && <div role="alert" className="ev-alert ev-alert--danger mt-3">{quoteError}</div>}
          </div>

          {selected.size > 0 && (
            <div className="mt-4 flex justify-end">
              <div className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                Total sélectionné&nbsp;: <span className="text-base ev-mono">{fmt(total)}</span>
              </div>
            </div>
          )}
        </>
      )}

      <NavButtons
        onBack={() => onBack(items, Array.from(selected), meta, detectedClient)}
        onNext={() => onNext(items, Array.from(selected), meta, detectedClient)}
        disabled={selected.size === 0 || analyzing}
      />
    </div>
  )
}

// ─── Step 3: Configuration ────────────────────────────────────────────────────

const PERIODICITE_OPTIONS: { key: Periodicite; label: string; sub: string; mult: number }[] = [
  { key: 'mensuelle',      label: 'Mensuelle',      sub: 'Prélèvement le même jour chaque mois', mult: 1 },
  { key: 'trimestrielle',  label: 'Trimestrielle',  sub: 'Un paiement tous les 3 mois',          mult: 3 },
  { key: 'annuelle',       label: 'Annuelle',        sub: 'Un seul paiement par an',               mult: 12 },
]

function Step3Config({
  totalAmount,
  documentType,
  lines,
  initial,
  onBack,
  onNext,
}: {
  totalAmount: number
  documentType: 'devis' | 'facture'
  lines: LineItem[]
  initial: { duration: Duration; notes: string; periodicite: Periodicite }
  onBack: (duration: Duration, notes: string, periodicite: Periodicite) => void
  onNext: (duration: Duration, notes: string, periodicite: Periodicite) => void
}) {
  const [duration, setDuration] = useState<Duration>(initial.duration)
  const [periodicite, setPeriodicite] = useState<Periodicite>(initial.periodicite)
  const [notes, setNotes] = useState(initial.notes)
  // Durées et loyers estimés d'après les barèmes en base (serveur) ; null = en cours de calcul
  const [options, setOptions] = useState<EstimateOption[] | null>(null)
  const equipment = useMemo(() => equipmentOf(lines.map(l => ({
    total_price: l.total_price, category: l.category ?? null, equipment_family: l.equipment_family ?? null, equipment_type: l.equipment_type ?? null,
  }))).mainEquipment, [lines])

  useEffect(() => {
    let cancelled = false
    fetch('/api/estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: totalAmount, documentType, equipment }),
    })
      .then(res => res.json())
      .then((data: { options?: EstimateOption[] }) => { if (!cancelled) setOptions(data.options ?? []) })
      .catch(() => { if (!cancelled) setOptions([]) })
    return () => { cancelled = true }
  }, [totalAmount, documentType, equipment])

  const durations = options === null ? [] : options.length ? options.map(o => o.months) : FALLBACK_DURATIONS
  // La durée choisie doit exister dans le barème : sinon, la plus proche de 36 mois
  const effectiveDuration = durations.includes(duration) || durations.length === 0
    ? duration
    : [...durations].sort((a, b) => Math.abs(a - 36) - Math.abs(b - 36))[0]
  const monthly = options?.find(o => o.months === effectiveDuration)?.monthly ?? null
  const opt = PERIODICITE_OPTIONS.find(o => o.key === periodicite)!
  const periodAmount = monthly == null ? null : monthly * opt.mult
  const periodLabel = periodicite === 'mensuelle' ? '/mois' : periodicite === 'trimestrielle' ? '/trimestre' : '/an'

  return (
    <div>
      <h2 className="ev-display text-xl mb-1" style={{ color: 'var(--ink)' }}>
        Configuration du financement
      </h2>
      <p className="text-sm mb-8" style={{ color: 'var(--ink-3)' }}>
        Montant total sélectionné : <strong className="ev-mono" style={{ color: 'var(--ink)' }}>{fmt(totalAmount)}</strong>
      </p>

      <div className="mb-8">
        <p className="text-sm font-medium mb-3" style={{ color: 'var(--ink)' }}>Durée souhaitée</p>
        {options === null ? (
          <p className="text-sm" style={{ color: 'var(--ink-3)' }}>Calcul des durées disponibles…</p>
        ) : (
          <div className="flex gap-3 flex-wrap">
            {durations.map(d => (
              <button
                key={d}
                type="button"
                aria-pressed={effectiveDuration === d}
                onClick={() => setDuration(d)}
                className={`ev-card ${effectiveDuration === d ? 'ev-card--selected' : 'ev-card--interactive'} px-5 py-2.5 text-sm font-medium transition-all`}
                style={{
                  background: effectiveDuration === d ? 'var(--accent-soft)' : 'var(--surface)',
                  color: effectiveDuration === d ? 'var(--accent-ink)' : 'var(--ink)',
                }}
              >
                {d} mois
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mb-8">
        <p className="text-sm font-medium mb-3" style={{ color: 'var(--ink)' }}>Périodicité de paiement</p>
        <div className="flex flex-col gap-2">
          {PERIODICITE_OPTIONS.map(o => (
            <label
              key={o.key}
              className={`ev-card ${periodicite === o.key ? 'ev-card--selected' : 'ev-card--interactive'} flex items-start gap-3 px-4 py-3 cursor-pointer transition-all`}
              style={{
                background: periodicite === o.key ? 'var(--accent-soft)' : 'var(--surface)',
              }}
            >
              <input
                type="radio"
                name="periodicite"
                value={o.key}
                checked={periodicite === o.key}
                onChange={() => setPeriodicite(o.key)}
                className="mt-0.5 shrink-0"
                style={{ accentColor: 'var(--accent)' }}
              />
              <div>
                <p className="text-sm font-medium" style={{ color: 'var(--ink)' }}>{o.label}</p>
                <p className="text-xs" style={{ color: 'var(--ink-3)' }}>{o.sub}</p>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* Estimate */}
      <div className="ev-card ev-card--paper p-6 mb-8">
        <p className="ev-kicker mb-1">Loyer estimé</p>
        {periodAmount == null ? (
          <p className="text-sm" style={{ color: 'var(--ink-2)' }}>
            {options === null
              ? 'Calcul en cours…'
              : 'Pas d’estimation automatique pour ce dossier : un conseiller everlease l’étudie après la transmission.'}
          </p>
        ) : (
          <>
            <p className="ev-mono" style={{ fontSize: '2rem', fontWeight: 600, color: 'var(--ink)', letterSpacing: '-0.03em' }}>
              {fmt(periodAmount)}
              <span className="text-base font-normal ml-1 font-sans" style={{ color: 'var(--ink-3)', letterSpacing: 0 }}>{periodLabel}</span>
            </p>
            {periodicite !== 'mensuelle' && monthly != null && (
              <p className="text-xs mt-1" style={{ color: 'var(--ink-3)' }}>
                soit <span className="ev-mono">{fmt(monthly)}</span>/mois équivalent
              </p>
            )}
          </>
        )}
        <p className="text-xs mt-2" style={{ color: 'var(--ink-3)' }}>
          Exemple illustratif sur {effectiveDuration} mois, hors assurance et services.
        </p>
        <p className="text-xs mt-1" style={{ color: 'var(--ink-3)' }}>
          Sous réserve d&apos;acceptation du dossier par le financeur.
        </p>
      </div>

      <div>
        <label className="ev-label">
          Remarques <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}>(optionnel)</span>
        </label>
        <textarea
          value={notes}
          onChange={e => setNotes(e.target.value)}
          placeholder="Informations complémentaires pour votre conseiller everlease…"
          rows={3}
          className="ev-input"
        />
      </div>

      <NavButtons
        onBack={() => onBack(effectiveDuration, notes, periodicite)}
        onNext={() => onNext(effectiveDuration, notes, periodicite)}
        disabled={options === null}
      />
    </div>
  )
}

// ─── Step 4: Confirmation ──────────────────────────────────────

function Step4Confirmation({
  requestId,
  documentType,
  selectedItems,
  lineItems,
  duration,
  notes,
  periodicite,
  meta,
  partner,
  partnerSiren,
  detectedClient,
}: {
  requestId: string
  documentType: 'devis' | 'facture'
  selectedItems: string[]
  lineItems: LineItem[]
  duration: Duration
  notes: string
  periodicite: Periodicite
  meta: DocumentMeta
  /** Compte d'un distributeur partenaire : il saisit son client ; le dossier part chez notre équipe, qui invite le client */
  partner: boolean
  /** SIREN du partenaire : jamais proposé comme client */
  partnerSiren: string | null
  /** Client lu sur le devis par l'IA, pour pré-remplir */
  detectedClient: DetectedClient | null
}) {
  const router = useRouter()
  const [clientCompany, setClientCompany] = useState<PickedCompany | null>(null)
  const [clientEmail, setClientEmail] = useState(detectedClient?.email ?? '')
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Lot 5 : accord du client à la transmission (pas pour un partenaire, qui envoie le dossier à son client)
  const [consent, setConsent] = useState(false)

  const items = lineItems.filter(i => selectedItems.includes(i.id))
  const totalAmount = items.reduce((s, i) => s + (i.total_price ?? 0), 0)

  // Soumission côté serveur : lignes, total recalculé, statut et matching (le navigateur n'écrit plus le dossier).
  // Un deuxième clic ou un rechargement ne duplique rien (route idempotente).
  async function submit() {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch(`/api/requests/${requestId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lines: items.map(i => ({
            description: i.description,
            quantity: i.quantity,
            unit_price: i.unit_price,
            total_price: i.total_price,
            category: i.category ?? null,
            equipment_family: i.equipment_family ?? null,
            equipment_type: i.equipment_type ?? null,
            quote_id: i.quote_id ?? null,
          })),
          durationMonths: duration,
          periodicite,
          documentType,
          notes,
          meta,
          ...(partner && clientCompany ? { client: { siren: clientCompany.siren, email: clientEmail } } : {}),
          ...(partner ? {} : { consent }),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? `Erreur lors de la soumission (${res.status})`)
      track('dossier_transmis', { partenaire: partner, offres: typeof data.offers === 'number' ? data.offers : 0 })
      // Partenaire : le dossier part chez notre équipe, il le suit depuis « Mes clients »
      if (partner) {
        router.push(`/app/partenaire?envoye=${requestId}`)
        return
      }
      // Offres déjà calculées (ou dossier déjà soumis) : directement sur la page du dossier
      if (data.status === 'already' || (typeof data.offers === 'number' && data.offers > 0)) {
        router.push(`/app/offres/${requestId}`)
        return
      }
      setSubmitted(true)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la soumission')
    } finally {
      setSubmitting(false)
    }
  }

  if (error) {
    return (
      <div className="text-center py-8">
        <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-6" style={{ background: 'var(--danger-soft)' }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path d="M12 8v4M12 16h.01" stroke="var(--danger)" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>
        <h2 className="ev-display text-xl mb-3" style={{ color: 'var(--ink)' }}>Erreur lors de la soumission</h2>
        <p className="text-sm mb-6 max-w-sm mx-auto" style={{ color: 'var(--danger)' }}>{error}</p>
        <button
          onClick={submit}
          disabled={submitting}
          className="ev-btn ev-btn--primary"
        >
          Réessayer
        </button>
      </div>
    )
  }

  if (submitted) {
    return (
      <div className="text-center py-8">
        <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-6" style={{ background: 'var(--accent-soft)' }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path d="M5 12l5 5L20 7" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <h2 className="ev-display mb-3" style={{ fontSize: 22, color: 'var(--ink)' }}>
          Votre demande est transmise
        </h2>
        <p className="text-sm mb-2 max-w-sm mx-auto" style={{ color: 'var(--ink-3)', lineHeight: 1.7 }}>
          Aucune offre automatique ne correspond encore à votre {documentType} : un conseiller everlease étudie votre dossier
          et vous rappelle sous 24 h ouvrées.
        </p>
        <p className="text-xs mb-8" style={{ color: 'var(--ink-3)' }}>Vous retrouverez son avancement dans « Offres ».</p>
        <button
          onClick={() => router.push('/app/offres')}
          className="ev-btn ev-btn--primary"
        >
          Voir mes demandes de financement
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M3 7h8M7 3l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    )
  }

  const eur = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
  const clientReady = !partner || (!!clientCompany && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail.trim()))

  return (
    <div className="max-w-md mx-auto py-8">
      <h2 className="ev-display text-xl mb-2 text-center" style={{ color: 'var(--ink)' }}>
        {partner ? 'Envoyer le dossier à everlease' : 'Transmettre votre demande'}
      </h2>
      <p className="text-sm mb-6 text-center" style={{ color: 'var(--ink-3)' }}>
        {partner
          ? 'Notre équipe vérifie le dossier, puis invite votre client quand il manque un élément ou qu’une offre est prête. Rien ne lui est envoyé avant. Vous suivez l’avancement dans « Mes clients ».'
          : 'Vérifiez le récapitulatif : everlease présente ensuite votre dossier à des financeurs adaptés.'}
      </p>
      {partner && (
        <div className="ev-card p-4 mb-4 flex flex-col gap-3">
          <p className="ev-kicker">Votre client</p>
          <div>
            <label className="ev-label" htmlFor="client-company">Société cliente</label>
            <ClientCompanyPicker
              value={clientCompany}
              onChange={setClientCompany}
              suggestion={detectedClient}
              excludeSiren={partnerSiren}
            />
          </div>
          <div>
            <label className="ev-label" htmlFor="client-email">Email de votre interlocuteur</label>
            <input
              id="client-email"
              type="email"
              value={clientEmail}
              onChange={e => setClientEmail(e.target.value)}
              placeholder="dirigeant@client.fr"
              className="ev-input"
            />
            {detectedClient?.email && clientEmail === detectedClient.email && (
              <p className="text-xs mt-1.5" style={{ color: 'var(--ink-3)' }}>Adresse lue sur le devis, à vérifier.</p>
            )}
          </div>
        </div>
      )}
      <dl className="ev-card divide-y divide-[var(--line)] mb-6">
        {[
          ['Document', documentType === 'facture' ? 'Facture (lease-back)' : 'Devis (leasing)'],
          ['Lignes financées', String(items.length)],
          ['Montant HT', eur(totalAmount)],
          ['Durée', `${duration} mois`],
          ['Périodicité', periodicite.charAt(0).toUpperCase() + periodicite.slice(1)],
        ].map(([label, value]) => (
          <div key={label} className="flex items-center justify-between px-4 py-3 text-sm">
            <dt style={{ color: 'var(--ink-3)' }}>{label}</dt>
            <dd className={label === 'Montant HT' || label === 'Durée' ? 'font-medium ev-mono' : 'font-medium'} style={{ color: 'var(--ink)', fontVariantNumeric: 'tabular-nums' }}>{value}</dd>
          </div>
        ))}
      </dl>
      {!partner && (
        <label className="flex items-start gap-3 mb-4 cursor-pointer text-sm" style={{ color: 'var(--ink-2)', lineHeight: 1.6 }}>
          <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-0.5 w-5 h-5 shrink-0" style={{ accentColor: 'var(--accent)' }} />
          <span>{CONSENT_TEXT}</span>
        </label>
      )}
      <button
        onClick={submit}
        disabled={submitting || items.length === 0 || !clientReady || (!partner && !consent)}
        className="ev-btn ev-btn--primary ev-btn--full"
      >
        {submitting ? 'Transmission de votre dossier…' : partner ? 'Envoyer le dossier à everlease' : 'Transmettre ma demande'}
      </button>
    </div>
  )
}

// ─── Main Wizard ──────────────────────────────────────────────────────────────

function Spinner() {
  return (
    <div className="py-16 flex justify-center">
      <div className="w-8 h-8 rounded-full border-2 animate-spin" style={{ borderColor: 'var(--line)', borderTopColor: 'var(--accent)' }} />
    </div>
  )
}

function Wizard({ resumeId }: { resumeId: string | null }) {
  const router = useRouter()
  const [step, setStep] = useState(1)
  const [resuming, setResuming] = useState(!!resumeId)

  // Step 1 data
  const [hasDocument, setHasDocument] = useState(false)
  const [documentType, setDocumentType] = useState<'devis' | 'facture'>('devis')
  const [requestId, setRequestId] = useState('')

  // Step 2 data (null tant que les lignes du document ne sont pas chargées)
  const [lines, setLines] = useState<{ items: LineItem[]; selected: string[]; meta: DocumentMeta; client: DetectedClient | null } | null>(null)

  // Compte d'un distributeur partenaire (société activée par l'équipe) : étape 4 « Votre client »
  const [partner, setPartner] = useState(false)
  const [partnerSiren, setPartnerSiren] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    const supabase = createClient()
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user || cancelled) return
      supabase.from('contacts').select('companies ( partner_enabled, siren )').eq('user_id', user.id).maybeSingle()
        .then(({ data }) => {
          const company = (data as unknown as { companies: { partner_enabled: boolean | null; siren: string | null } | null } | null)?.companies
          if (cancelled) return
          setPartner(!!company?.partner_enabled)
          setPartnerSiren(company?.siren ?? null)
        })
    })
    return () => { cancelled = true }
  }, [])

  // Step 3 data
  const [config, setConfig] = useState<{ duration: Duration; notes: string; periodicite: Periodicite }>({ duration: 36, notes: '', periodicite: 'mensuelle' })

  // Reprise d'un brouillon : on repart de l'étape des lignes, sans rien recréer
  useEffect(() => {
    if (!resumeId) return
    let cancelled = false
    createClient()
      .from('financing_requests')
      .select('id, status, document_url, document_type, assisted_at')
      .eq('id', resumeId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        if (!data) {
          router.replace('/app/nouveau')
          return
        }
        // Dossier préparé par notre équipe : il se complète depuis sa page, pas dans ce parcours
        if (data.status !== RS.draft || data.assisted_at) {
          router.replace(requestDestination(data.id, data.status, !!data.assisted_at))
          return
        }
        setRequestId(data.id)
        if (data.document_type === 'facture') setDocumentType('facture')
        setHasDocument(!!data.document_url)
        setStep(data.document_url ? 2 : 1)
        setResuming(false)
      })
    return () => { cancelled = true }
  }, [resumeId, router])

  const totalAmount = (lines?.items ?? [])
    .filter(i => lines?.selected.includes(i.id))
    .reduce((s, i) => s + (i.total_price ?? 0), 0)

  function handleStep1(data: { documentType: 'devis' | 'facture'; requestId: string; replaced: boolean }) {
    track('devis_depose', { type: data.documentType })
    // Premier dépôt : l'adresse porte le brouillon, un rechargement le retrouve
    if (!requestId) {
      router.replace(`/app/nouveau?request=${data.requestId}`, { scroll: false })
      return
    }
    setDocumentType(data.documentType)
    setHasDocument(true)
    if (data.replaced) setLines(null)
    setStep(2)
  }

  function keepLines(items: LineItem[], selected: string[], meta: DocumentMeta, client: DetectedClient | null) {
    setLines({ items, selected, meta, client })
    if (items.length === 0) return
    // Pour la reprise plus tard : la soumission renvoie de toute façon les lignes choisies
    fetch(`/api/requests/${requestId}/draft`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectedIds: selected }),
    }).catch(err => console.error('[nouveau] sélection non enregistrée', err))
  }

  return (
    <div className="flex flex-col flex-1">
      <div className="border-b h-12 flex items-center px-6 shrink-0" style={{ borderColor: 'var(--line)', background: '#fff' }}>
        <Link href={partner ? '/app/partenaire' : '/app/dashboard'} className="text-sm transition-colors" style={{ color: 'var(--ink-3)' }}>{partner ? 'Mes clients' : 'Tableau de bord'}</Link>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="mx-1.5">
          <path d="M4 2l4 4-4 4" stroke="var(--line-strong)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="text-sm font-medium" style={{ color: 'var(--ink)' }}>{partner ? 'Nouveau dossier client' : 'Nouveau financement'}</span>
        <TopActions />
      </div>

      <div className="flex-1 max-w-2xl w-full mx-auto px-6 py-10">
        <ProgressBar step={step} total={4} />
        {partner && step === 1 && !requestId && (
          <p className="text-sm mb-6 -mt-2" style={{ color: 'var(--ink-3)' }}>
            Pas de devis sous la main ? <Link href="/app/partenaire/demande" className="underline" style={{ color: 'var(--ink)' }}>Faites une demande rapide</Link> avec le SIREN de votre client et le montant.
          </p>
        )}

        {resuming ? <Spinner /> : (
          <>
            {step === 1 && (
              <Step1Upload requestId={requestId} hasDocument={hasDocument} initialType={documentType} onNext={handleStep1} />
            )}
            {step === 2 && (
              <Step2Lines
                requestId={requestId}
                initial={lines}
                documentType={documentType}
                onDocumentTypeChange={setDocumentType}
                onBack={(items, selected, meta, client) => { keepLines(items, selected, meta, client); setStep(1) }}
                onNext={(items, selected, meta, client) => { keepLines(items, selected, meta, client); setStep(3) }}
              />
            )}
            {step === 3 && (
              <Step3Config
                totalAmount={totalAmount}
                documentType={documentType}
                lines={(lines?.items ?? []).filter(i => lines?.selected.includes(i.id))}
                initial={config}
                onBack={(duration, notes, periodicite) => { setConfig({ duration, notes, periodicite }); setStep(2) }}
                onNext={(duration, notes, periodicite) => { setConfig({ duration, notes, periodicite }); setStep(4) }}
              />
            )}
            {step === 4 && lines && (
              <Step4Confirmation
                requestId={requestId}
                documentType={documentType}
                selectedItems={lines.selected}
                lineItems={lines.items}
                duration={config.duration}
                notes={config.notes}
                periodicite={config.periodicite}
                meta={lines.meta}
                partner={partner}
                partnerSiren={partnerSiren}
                detectedClient={lines.client}
              />
            )}
          </>
        )}
      </div>
    </div>
  )
}

// La clé repart de zéro quand l'adresse change de brouillon (lien « Nouveau financement » pendant une reprise).
function WizardFromUrl() {
  const resumeId = useSearchParams().get('request')
  return <Wizard key={resumeId ?? 'new'} resumeId={resumeId} />
}

export default function NouveauPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <WizardFromUrl />
    </Suspense>
  )
}
