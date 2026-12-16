import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  dossierTotal, needsNewOffers, primaryMeta, primaryQuote, QUOTE_COLUMNS, quotePathAllowed, reselectedLineIds, sortQuotes,
  type QuoteDocumentType, type RequestQuote,
} from '@/lib/request-quotes'
import type { DraftLine, DraftMeta } from '@/lib/draft-workflow'
import { OS, RS } from '@/lib/status'

// Plusieurs devis par dossier : lecture et écriture en base (service role). Règles : lib/request-quotes.ts.
// Les droits (propriétaire du brouillon, rôle de l'équipe) sont vérifiés par l'appelant.

const PUBLIC_PREFIX = '/storage/v1/object/public/documents/'

export type QuoteLineRow = DraftLine & { id: string; quote_id: string | null }
const LINE_COLUMNS = 'id, quote_id, description, quantity, unit_price, total_price, category, equipment_family, equipment_type, selected'

/** Devis du dossier. Avant la migration (table absente), une liste vide : le dossier se lit comme avant. */
export async function loadQuotes(db: SupabaseClient, requestId: string): Promise<RequestQuote[]> {
  const { data, error } = await db.from('request_quotes').select(QUOTE_COLUMNS).eq('request_id', requestId)
  if (error) return []
  return sortQuotes((data ?? []) as RequestQuote[])
}

export async function loadQuoteLines(db: SupabaseClient, requestId: string): Promise<QuoteLineRow[]> {
  const { data, error } = await db.from('line_items').select(LINE_COLUMNS).eq('request_id', requestId)
  if (error) throw new Error(`Lignes : lecture impossible (${error.message})`)
  return (data ?? []) as QuoteLineRow[]
}

type RequestRow = {
  id: string; user_id: string | null; company_id: string | null; status: string; document_url: string | null; document_type: string | null
  supplier_name: string | null; supplier_address: string | null; supplier_siren: string | null; document_number: string | null; document_date: string | null
}
const REQUEST_COLUMNS = 'id, user_id, company_id, status, document_url, document_type, supplier_name, supplier_address, supplier_siren, document_number, document_date'

export async function loadQuoteRequest(db: SupabaseClient, requestId: string): Promise<RequestRow | null> {
  const { data } = await db.from('financing_requests').select(REQUEST_COLUMNS).eq('id', requestId).maybeSingle()
  return (data as RequestRow | null) ?? null
}

/** Chemin de stockage tiré d'une URL publique historique (`document_url`). */
export function pathOfUrl(url: string | null): string | null {
  if (!url) return null
  const i = url.indexOf(PUBLIC_PREFIX)
  if (i < 0) return null
  try {
    return decodeURIComponent(url.slice(i + PUBLIC_PREFIX.length)) || null
  } catch {
    return null
  }
}

/**
 * Devis du dossier, créés si besoin comme la migration : un dossier déposé avant (ou par l'ancien code) reçoit un
 * devis avec ses références, et ses lignes y sont rattachées. Sans effet si le dossier a déjà ses devis.
 */
export async function ensureQuotes(db: SupabaseClient, request: RequestRow): Promise<RequestQuote[]> {
  const existing = await loadQuotes(db, request.id)
  const { data: orphans } = await db.from('line_items').select('id').eq('request_id', request.id).is('quote_id', null)
  if (existing.length > 0) {
    if ((orphans ?? []).length > 0) await db.from('line_items').update({ quote_id: existing[0].id }).eq('request_id', request.id).is('quote_id', null)
    return existing
  }
  if (!request.document_url && !request.supplier_name && (orphans ?? []).length === 0) return []
  const { data, error } = await db.from('request_quotes').insert({
    request_id: request.id, position: 0,
    document_path: pathOfUrl(request.document_url),
    document_type: request.document_type === 'facture' ? 'facture' : 'devis',
    supplier_name: request.supplier_name, supplier_address: request.supplier_address, supplier_siren: request.supplier_siren,
    document_number: request.document_number, document_date: request.document_date,
  }).select(QUOTE_COLUMNS).single()
  if (error || !data) throw new Error(`Devis : création impossible (${error?.message})`)
  await db.from('line_items').update({ quote_id: data.id }).eq('request_id', request.id).is('quote_id', null)
  return [data as RequestQuote]
}

export async function createQuote(db: SupabaseClient, values: {
  requestId: string; position: number; documentPath: string | null; documentType: QuoteDocumentType; createdBy: string | null; meta?: Partial<DraftMeta>
}): Promise<RequestQuote> {
  const { data, error } = await db.from('request_quotes').insert({
    request_id: values.requestId, position: values.position, document_path: values.documentPath, document_type: values.documentType,
    created_by: values.createdBy, ...(values.meta ?? {}),
  }).select(QUOTE_COLUMNS).single()
  if (error || !data) throw new Error(`Devis : création impossible (${error?.message})`)
  return data as RequestQuote
}

/** Lignes lues sur un devis : elles remplacent celles qu'il avait (deux lectures simultanées ne doublent rien). */
export async function saveQuoteLines(db: SupabaseClient, requestId: string, quoteId: string, lines: DraftLine[], meta: DraftMeta): Promise<QuoteLineRow[]> {
  const { error: metaErr } = await db.from('request_quotes').update(meta).eq('id', quoteId).eq('request_id', requestId)
  if (metaErr) throw new Error(`Devis : écriture impossible (${metaErr.message})`)
  const { error: delErr } = await db.from('line_items').delete().eq('quote_id', quoteId)
  if (delErr) throw new Error(`Lignes : suppression impossible (${delErr.message})`)
  const { data, error } = await db.from('line_items').insert(lines.map(l => ({ ...l, request_id: requestId, quote_id: quoteId }))).select(LINE_COLUMNS)
  if (error) throw new Error(`Lignes : écriture impossible (${error.message})`)
  return (data ?? []) as QuoteLineRow[]
}

/** Supprime un devis (brouillon du client) : ses lignes partent avec lui (cascade). */
export async function deleteQuote(db: SupabaseClient, requestId: string, quoteId: string): Promise<RequestQuote | null> {
  const { data, error } = await db.from('request_quotes').delete().eq('id', quoteId).eq('request_id', requestId).select(QUOTE_COLUMNS)
  if (error) throw new Error(`Devis : suppression impossible (${error.message})`)
  return ((data ?? [])[0] as RequestQuote | undefined) ?? null
}

/** Écarter un devis : il reste au dossier avec son motif, ses lignes sont décochées. */
export async function excludeQuote(db: SupabaseClient, requestId: string, quoteId: string, by: string, reason: string): Promise<boolean> {
  const { data, error } = await db.from('request_quotes')
    .update({ excluded_at: new Date().toISOString(), excluded_by: by, excluded_reason: reason })
    .eq('id', quoteId).eq('request_id', requestId).is('excluded_at', null).select('id')
  if (error) throw new Error(`Devis : écriture impossible (${error.message})`)
  if (!data?.length) return false
  const { error: lineErr } = await db.from('line_items').update({ selected: false }).eq('quote_id', quoteId)
  if (lineErr) throw new Error(`Lignes : écriture impossible (${lineErr.message})`)
  return true
}

/** Réintégrer un devis écarté : ses lignes chiffrées sont recochées. */
export async function restoreQuote(db: SupabaseClient, requestId: string, quoteId: string): Promise<boolean> {
  const { data, error } = await db.from('request_quotes')
    .update({ excluded_at: null, excluded_by: null, excluded_reason: null })
    .eq('id', quoteId).eq('request_id', requestId).not('excluded_at', 'is', null).select('id')
  if (error) throw new Error(`Devis : écriture impossible (${error.message})`)
  if (!data?.length) return false
  const ids = reselectedLineIds(await loadQuoteLines(db, requestId), quoteId)
  if (ids.length) await db.from('line_items').update({ selected: true }).in('id', ids)
  return true
}

/** Coche ou décoche une ligne d'un devis retenu. */
export async function setLineSelected(db: SupabaseClient, requestId: string, lineId: string, selected: boolean): Promise<boolean> {
  const { data: line } = await db.from('line_items').select('id, quote_id').eq('id', lineId).eq('request_id', requestId).maybeSingle()
  if (!line) return false
  const quoteId = (line as { quote_id: string | null }).quote_id
  if (selected && quoteId) {
    const { data: q } = await db.from('request_quotes').select('excluded_at').eq('id', quoteId).maybeSingle()
    if ((q as { excluded_at: string | null } | null)?.excluded_at) return false
  }
  const { error } = await db.from('line_items').update({ selected }).eq('id', lineId)
  if (error) throw new Error(`Ligne : écriture impossible (${error.message})`)
  return true
}

/**
 * Recalcule le dossier après un changement de devis : montant (lignes cochées des devis retenus) et références du
 * premier devis retenu, recopiées sur le dossier. Renvoie le nouveau montant.
 */
export async function syncRequestFromQuotes(db: SupabaseClient, request: Pick<RequestRow, 'id' | 'user_id'>): Promise<number> {
  const [quotes, lines] = await Promise.all([loadQuotes(db, request.id), loadQuoteLines(db, request.id)])
  const total = dossierTotal(quotes, lines)
  const first = primaryQuote(quotes)
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  // Le document du dossier suit le premier devis quand son fichier est rangé chez le client (format historique)
  const documentUrl = first?.document_path && supabaseUrl && request.user_id && first.document_path.startsWith(`${request.user_id}/`)
    ? `${supabaseUrl.replace(/\/+$/, '')}${PUBLIC_PREFIX}${first.document_path}` : undefined
  const { error } = await db.from('financing_requests').update({
    total_amount: quotes.length ? total : undefined,
    ...(quotes.length ? primaryMeta(first) : {}),
    ...(documentUrl ? { document_url: documentUrl } : {}),
    updated_at: new Date().toISOString(),
  }).eq('id', request.id)
  if (error) throw new Error(`Dossier : écriture impossible (${error.message})`)
  return total
}

/**
 * Dossier transmis dont les devis ont changé (choix de Louis du 16/12/2026) : tant qu'aucune offre n'est choisie,
 * les offres indicatives du matching sont recalculées sur le nouveau montant ; les offres manuelles restent.
 */
export async function refreshIndicativeOffers(db: SupabaseClient, requestId: string): Promise<{ offers: number } | null> {
  const { data: req } = await db.from('financing_requests').select('status').eq('id', requestId).maybeSingle()
  const status = (req as { status: string } | null)?.status
  if (!status || !needsNewOffers(status)) return null
  const { error } = await db.from('offers').delete().eq('request_id', requestId).eq('source', 'matching').eq('status', OS.indicative).eq('selected', false)
  if (error) throw new Error(`Offres : suppression impossible (${error.message})`)
  if (status !== RS.submitted) {
    const { data } = await db.from('financing_requests').update({ status: RS.submitted }).eq('id', requestId).eq('status', status).select('id')
    if (!data?.length) return null
  }
  const { runMatching } = await import('@/lib/matching')
  return runMatching(db, requestId)
}

/** Lien temporaire vers le fichier d'un devis, seulement s'il est rangé chez son propriétaire, sa société ou le dossier. */
export async function quoteFileUrl(db: SupabaseClient, quote: RequestQuote, owner: { userId: string | null; companyId: string | null }, expiresInSeconds = 3600): Promise<string | null> {
  if (!quotePathAllowed(quote.document_path, { ...owner, requestId: quote.request_id })) return null
  const { data, error } = await db.storage.from('documents').createSignedUrl(quote.document_path, expiresInSeconds)
  return error || !data ? null : data.signedUrl
}
