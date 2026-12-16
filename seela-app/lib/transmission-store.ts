import 'server-only'
import { keptQuotes, quoteLabel, quotePathAllowed, suppliersOf, type RequestQuote } from '@/lib/request-quotes'
import { loadQuotes } from '@/lib/request-quotes-store'
// Lot 5 « Transmission » : lecture et écriture en base (service role). Règles : lib/transmission.ts.
import { createHmac } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { adminContact } from '@/lib/admin-contact'
import { documentPath } from '@/lib/documents'
import type { PieceDoc } from '@/lib/pieces'
import { RS } from '@/lib/status'
import {
  LINK_DAYS, leaserSafeReading, readShareToken, shareToken, sharedDocs,
  type ShareEvent, type ShareLinkRow, type SharedDoc, type SharedDocs, type SubmissionRow,
} from '@/lib/transmission'

/**
 * Clé des liens de partage : SHARE_LINK_SECRET si elle est posée, sinon dérivée de la clé service role (secret serveur
 * déjà présent partout). Changer l'une ou l'autre invalide les liens en cours : en recréer depuis la fiche.
 */
function shareSecret(): string {
  const own = process.env.SHARE_LINK_SECRET
  if (own) return own
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return ''
  return createHmac('sha256', key).update('everlease-share-links-v1').digest('base64url')
}

const APP_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.everlease.fr').replace(/\/+$/, '')

export const shareUrl = (linkId: string) => `${APP_URL}/f/${shareToken(linkId, shareSecret())}`
export const linkIdFromToken = (token: string) => readShareToken(token, shareSecret())

export const SUBMISSION_COLUMNS =
  'id, request_id, leaser_id, channel, status, sent_at, sent_by, responded_at, response_note, external_ref, credit_note_path, credit_note_name, share_analysis, created_at'

export type SubmissionFull = SubmissionRow & {
  share_analysis: boolean
  sent_by: string | null
  leaser_name: string
  leaser_type: string | null
  contact_name: string | null
  contact_email: string | null
  link: ShareLinkRow | null
  events: ShareEvent[]
}

type LeaserJoin = { name: string; public_kind: string | null; referent_name: string | null; referent_email: string | null }

/** Envois d'un ou plusieurs dossiers, avec le dernier lien de chacun et ses événements. */
export async function loadSubmissions(db: SupabaseClient, requestIds: string[]): Promise<SubmissionFull[]> {
  if (requestIds.length === 0) return []
  const { data, error } = await db.from('request_submissions')
    .select(`${SUBMISSION_COLUMNS}, leasers(name, public_kind, referent_name, referent_email)`)
    .in('request_id', requestIds).order('created_at')
  if (error) throw new Error(`Envois illisibles : ${error.message}`)
  const subs = (data ?? []) as unknown as (SubmissionRow & { share_analysis: boolean; sent_by: string | null; leasers: LeaserJoin | null })[]
  if (subs.length === 0) return []

  const { data: links } = await db.from('share_links').select('id, submission_id, expires_at, revoked_at, created_at')
    .in('submission_id', subs.map(s => s.id)).order('created_at', { ascending: false })
  const latest = new Map<string, ShareLinkRow>()
  for (const l of (links ?? []) as (ShareLinkRow & { submission_id: string })[]) if (!latest.has(l.submission_id)) latest.set(l.submission_id, l)

  const linkIds = [...latest.values()].map(l => l.id)
  const { data: events } = linkIds.length
    ? await db.from('share_link_events').select('link_id, kind, label, created_at').in('link_id', linkIds).order('created_at', { ascending: false }).limit(2000)
    : { data: [] }

  return subs.map(s => ({
    ...s,
    leaser_name: s.leasers?.name ?? 'Financeur',
    leaser_type: s.leasers?.public_kind ?? null,
    contact_name: s.leasers?.referent_name ?? null,
    contact_email: s.leasers?.referent_email ?? null,
    link: latest.get(s.id) ?? null,
    events: ((events ?? []) as ShareEvent[]).filter(e => e.link_id === latest.get(s.id)?.id),
  }))
}

export async function loadSubmission(db: SupabaseClient, submissionId: string): Promise<(SubmissionRow & { share_analysis: boolean }) | null> {
  const { data } = await db.from('request_submissions').select(SUBMISSION_COLUMNS).eq('id', submissionId).maybeSingle()
  return (data as (SubmissionRow & { share_analysis: boolean }) | null) ?? null
}

/** Ajoute un financeur au dossier (une seule ligne par financeur). Renvoie l'id de l'envoi. */
export async function ensureSubmission(db: SupabaseClient, requestId: string, leaserId: string, adminId: string | null): Promise<string> {
  const { data: existing } = await db.from('request_submissions').select('id').eq('request_id', requestId).eq('leaser_id', leaserId).maybeSingle()
  if (existing) return (existing as { id: string }).id
  const { data: leaser } = await db.from('leasers').select('transmission_channel').eq('id', leaserId).maybeSingle()
  const channel = (leaser as { transmission_channel?: string } | null)?.transmission_channel === 'portal' ? 'portal' : 'link'
  const { data, error } = await db.from('request_submissions')
    .insert({ request_id: requestId, leaser_id: leaserId, channel, created_by: adminId }).select('id').single()
  if (error) {
    // Course entre deux clics : la ligne existe déjà
    const { data: again } = await db.from('request_submissions').select('id').eq('request_id', requestId).eq('leaser_id', leaserId).maybeSingle()
    if (again) return (again as { id: string }).id
    throw new Error(`Financeur non ajouté : ${error.message}`)
  }
  return (data as { id: string }).id
}

/** Nouveau lien de 30 jours ; les liens précédents de cet envoi sont révoqués. */
export async function createShareLink(db: SupabaseClient, submissionId: string, adminId: string, now = new Date()): Promise<ShareLinkRow> {
  await db.from('share_links').update({ revoked_at: now.toISOString() }).eq('submission_id', submissionId).is('revoked_at', null)
  const expires = new Date(now.getTime() + LINK_DAYS * 86400_000)
  const { data, error } = await db.from('share_links')
    .insert({ submission_id: submissionId, expires_at: expires.toISOString(), created_by: adminId })
    .select('id, expires_at, revoked_at, created_at').single()
  if (error || !data) throw new Error(`Lien non créé : ${error?.message}`)
  return data as ShareLinkRow
}

export async function latestLink(db: SupabaseClient, submissionId: string): Promise<ShareLinkRow | null> {
  const { data } = await db.from('share_links').select('id, expires_at, revoked_at, created_at')
    .eq('submission_id', submissionId).order('created_at', { ascending: false }).limit(1)
  return ((data ?? [])[0] as ShareLinkRow | undefined) ?? null
}

// ─── Page du financeur ────────────────────────────────────────────────────────

export type ShareContext = {
  linkId: string
  expiresAt: string
  submission: SubmissionRow & { share_analysis: boolean; sent_by: string | null; created_by: string | null }
  leaserName: string
  leaserContact: string | null
  request: {
    id: string; user_id: string | null; company_id: string | null; asset_label: string | null; total_amount: number | null
    duration_months: number | null; document_type: string | null; document_url: string | null; supplier_name: string | null
    document_number: string | null; document_date: string | null; consent_at: string | null; created_at: string
    line_items: { description: string | null; selected: boolean | null }[] | null
  }
  company: { name: string; siren: string | null; legal_form: string | null; naf_code: string | null; creation_year: number | null; address: string | null; sector: string | null } | null
  director: string | null
  analysis: { avis: string; synthese: string; points_forts: string[]; points_vigilance: string[] } | null
  docs: SharedDocs
  contact: { name: string; email: string | null } | null
  /** Fournisseurs des devis retenus (plusieurs devis par dossier) ; vide avant la migration. */
  suppliers: string[]
}

/** Tout ce que montre le lien, ou null s'il est faux, révoqué ou expiré (même réponse dans les trois cas). */
export async function loadShareContext(db: SupabaseClient, token: string, now = new Date()): Promise<ShareContext | null> {
  const linkId = linkIdFromToken(token)
  if (!linkId) return null
  const { data: link } = await db.from('share_links').select('id, submission_id, expires_at, revoked_at').eq('id', linkId).maybeSingle()
  const l = link as { id: string; submission_id: string; expires_at: string; revoked_at: string | null } | null
  if (!l || l.revoked_at || new Date(l.expires_at) <= now) return null

  const { data: sub } = await db.from('request_submissions').select(`${SUBMISSION_COLUMNS}, created_by, leasers(name, referent_name)`).eq('id', l.submission_id).maybeSingle()
  if (!sub) return null
  const submission = sub as unknown as ShareContext['submission'] & { leasers: { name: string; referent_name: string | null } | null }
  if (submission.status === 'refused') return null

  const { data: req } = await db.from('financing_requests')
    .select('id, user_id, company_id, status, assisted_at, asset_label, total_amount, duration_months, document_type, document_url, supplier_name, document_number, document_date, consent_at, created_at, line_items(description, selected)')
    .eq('id', submission.request_id).maybeSingle()
  const request = req as (ShareContext['request'] & { status: string; assisted_at: string | null }) | null
  // Un dossier préparé par l'équipe se transmet avant d'être complet ; le brouillon d'un client, jamais
  if (!request || (request.status === RS.draft && !request.assisted_at) || request.status === RS.refused) return null

  const quotes = await loadQuotes(db, request.id)
  const [company, docs, analysis, contact] = await Promise.all([
    request.company_id
      ? db.from('companies').select('name, siren, legal_form, naf_code, creation_year, address, sector').eq('id', request.company_id).maybeSingle().then(r => r.data as ShareContext['company'])
      : Promise.resolve(null),
    loadSharedDocs(db, request, quotes),
    submission.share_analysis ? loadAnalysis(db, request.id) : Promise.resolve(null),
    loadContact(db, submission.sent_by ?? submission.created_by),
  ])

  return {
    linkId: l.id, expiresAt: l.expires_at, submission, leaserName: submission.leasers?.name ?? 'Financeur', leaserContact: submission.leasers?.referent_name ?? null,
    request, company, director: null, analysis, docs, contact, suppliers: suppliersOf(quotes),
  }
}

async function loadAnalysis(db: SupabaseClient, requestId: string): Promise<ShareContext['analysis']> {
  const [{ data }, { data: leasers }] = await Promise.all([
    db.from('credit_analyses').select('avis, analysis').eq('request_id', requestId).order('created_at', { ascending: false }).limit(1),
    db.from('leasers').select('name'),
  ])
  const row = (data ?? [])[0] as { avis: string; analysis: { synthese?: string; points_forts?: string[]; points_vigilance?: string[] } } | undefined
  if (!row?.analysis?.synthese) return null
  // Seulement ces trois champs, sans l'avis : jamais le placement, les questions, les pièces à demander,
  // ni une phrase qui nomme un financeur, une offre ou un taux
  const safe = leaserSafeReading({
    synthese: row.analysis.synthese,
    points_forts: row.analysis.points_forts ?? [],
    points_vigilance: row.analysis.points_vigilance ?? [],
  }, ((leasers ?? []) as { name: string }[]).map(l => l.name))
  if (!safe.synthese) return null
  return {
    avis: row.avis,
    synthese: safe.synthese,
    points_forts: safe.points_forts.slice(0, 6),
    points_vigilance: safe.points_vigilance.slice(0, 6),
  }
}

async function loadContact(db: SupabaseClient, userId: string | null): Promise<ShareContext['contact']> {
  if (!userId) return null
  const { name, email } = await adminContact(db, userId)
  return name ? { name, email } : null
}

/** Le devis du parcours en ligne (document de la demande) porte cet identifiant. */
export const REQUEST_DOCUMENT_ID = 'devis'

async function loadSharedDocs(db: SupabaseClient, request: ShareContext['request'], quotes: RequestQuote[] = []): Promise<SharedDocs> {
  const empty: SharedDocs = { materiel: [], societe: [] }
  const [docsRes, piecesRes] = await Promise.all([
    request.company_id
      ? db.from('company_documents').select('id, kind, status, path, file_name, review_note, created_at, reviewed_at, deleted_at, period_end, request_piece_id').eq('company_id', request.company_id)
      : Promise.resolve({ data: [] as PieceDoc[] }),
    db.from('request_pieces').select('id, label').eq('request_id', request.id),
  ])
  const pieces = (piecesRes.data ?? []) as { id: string; label: string | null }[]
  const labels = new Map(pieces.filter(p => p.label).map(p => [p.id, p.label!]))
  const out = request.company_id ? sharedDocs((docsRes.data ?? []) as PieceDoc[], new Set(pieces.map(p => p.id)), labels) : empty

  // Un devis écarté par l'équipe n'est jamais montré au financeur
  const excluded = new Set(quotes.filter(q => q.excluded_at && q.document_path).map(q => q.document_path!))
  const firstKept = keptQuotes(quotes)[0] ?? null

  // Devis déposé dans le parcours en ligne, s'il n'y a pas déjà un devis validé
  if (request.document_url && request.user_id && !out.materiel.some(d => d.label.startsWith('Devis'))) {
    const path = documentPath(request.document_url, request.user_id)
    if (path && !excluded.has(path) && !(quotes.length && !firstKept)) {
      const label = request.document_type === 'facture' ? 'Facture' : 'Devis'
      const doc: SharedDoc = {
        id: REQUEST_DOCUMENT_ID,
        label: `${label}${request.document_number ? ` n° ${request.document_number}` : ''}${request.supplier_name ? ` · ${request.supplier_name}` : ''}`,
        detail: request.document_date ? `Daté du ${new Date(request.document_date).toLocaleDateString('fr-FR')}` : 'Déposé avec la demande',
        path, fileName: path.split('/').pop() ?? null,
      }
      out.materiel.unshift(doc)
    }
  }

  // Les autres devis retenus du dossier, chacun avec son fichier
  const shown = new Set(out.materiel.map(d => d.path))
  for (const q of keptQuotes(quotes)) {
    if (!q.document_path || shown.has(q.document_path)) continue
    if (!quotePathAllowed(q.document_path, { userId: request.user_id, companyId: request.company_id, requestId: request.id })) continue
    out.materiel.push({
      id: `devis-${q.id}`,
      label: quoteLabel(q),
      detail: q.document_date ? `Daté du ${new Date(q.document_date).toLocaleDateString('fr-FR')}` : 'Joint au dossier',
      path: q.document_path, fileName: q.document_path.split('/').pop() ?? null,
    })
    shown.add(q.document_path)
  }
  return out
}

/** Chemin de stockage d'une pièce montrée par ce lien, ou null si elle n'en fait pas partie. */
export function sharedPath(ctx: ShareContext, documentId: string): { path: string; label: string } | null {
  if (documentId === 'note' && ctx.submission.credit_note_path) return { path: ctx.submission.credit_note_path, label: 'Note de crédit' }
  const doc = [...ctx.docs.materiel, ...ctx.docs.societe].find(d => d.id === documentId)
  return doc ? { path: doc.path, label: doc.label } : null
}

export async function logShareEvent(db: SupabaseClient, linkId: string, kind: 'open' | 'download', label: string | null = null, documentId: string | null = null): Promise<void> {
  const uuid = documentId && /^[0-9a-f-]{36}$/i.test(documentId) ? documentId : null
  await db.from('share_link_events').insert({ link_id: linkId, kind, label, document_id: uuid })
}

/** Dossier de stockage des notes de crédit jointes par l'équipe. */
export const creditNoteFolder = (requestId: string) => `submissions/${requestId}/`
