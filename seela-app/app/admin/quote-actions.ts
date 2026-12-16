'use server'

import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logAdminEvent, requireAdmin, type Admin } from '@/lib/admin'
import { can } from '@/lib/admin-roles'
import { isUuid } from '@/lib/admin-request-detail'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES, MAX_IMAGE_BYTES } from '@/lib/documents'
import { parseAnalysis } from '@/lib/draft-workflow'
import { assertCanAdd, dossierTotal, nextPosition, parseExcludeReason, QuoteError, quoteFolder, quoteLabel, quotesEditable } from '@/lib/request-quotes'
import {
  createQuote, deleteQuote, ensureQuotes, excludeQuote, loadQuoteLines, loadQuoteRequest, loadQuotes, refreshIndicativeOffers,
  restoreQuote, saveQuoteLines, setLineSelected, syncRequestFromQuotes,
} from '@/lib/request-quotes-store'

// Plusieurs devis par dossier, côté équipe (cadrage validé par Louis le 16/12/2026) : ajouter un devis lu par l'IA,
// écarter un devis qu'un financeur refuserait (motif), le réintégrer, cocher ou décocher une ligne.
// Droit `decide_requests` vérifié ici ; devis figés dès qu'une offre est choisie.

export type QuoteActionState = { ok: boolean; message: string } | null

async function editor(): Promise<{ error: string } | { error: null; admin: Admin; db: SupabaseClient }> {
  const admin = await requireAdmin()
  if (!can(admin.role, 'decide_requests')) return { error: 'Votre rôle ne permet pas cette action.' }
  if (!isServiceRoleConfigured()) return { error: SERVICE_ROLE_MISSING_MESSAGE }
  return { error: null, admin, db: createAdminClient() }
}

const refresh = (requestId: string) => {
  revalidatePath(`/admin/dossiers/${requestId}`)
  revalidatePath('/admin/dossiers', 'layout')
}

/** Dossier modifiable : en préparation, ou transmis tant qu'aucune offre n'est choisie. */
async function editableRequest(db: SupabaseClient, requestId: string) {
  if (!isUuid(requestId)) return { error: 'Dossier introuvable.' } as const
  const request = await loadQuoteRequest(db, requestId)
  if (!request) return { error: 'Dossier introuvable.' } as const
  const { data: offers } = await db.from('offers').select('status, selected').eq('request_id', requestId)
  if (!quotesEditable(request.status, (offers ?? []) as { status: string | null; selected: boolean | null }[])) {
    return { error: 'Une offre est déjà choisie : les devis de ce dossier sont figés.' } as const
  }
  return { error: null, request } as const
}

/** Après un changement : montant et fournisseur du dossier, puis offres indicatives si le dossier est transmis. */
async function afterChange(db: SupabaseClient, request: { id: string; user_id: string | null }) {
  const total = await syncRequestFromQuotes(db, request)
  const matching = await refreshIndicativeOffers(db, request.id).catch(err => {
    console.error('[devis] offres non recalculées', err)
    return null
  })
  const amount = total.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
  return { total, note: `Montant du dossier : ${amount} € HT${matching ? ` · ${matching.offers} offre${matching.offers > 1 ? 's' : ''} indicative${matching.offers > 1 ? 's' : ''} recalculée${matching.offers > 1 ? 's' : ''}` : ''}` }
}

/** Lien d'envoi signé pour un devis ajouté par l'équipe, rangé sous le dossier. */
export async function quoteUploadAction(input: { requestId: string; fileName: string; mimeType: string; size: number }): Promise<{ ok: true; path: string; token: string } | { ok: false; message: string }> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const target = await editableRequest(ctx.db, input.requestId)
  if (target.error !== null) return { ok: false, message: target.error }
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(input.mimeType)) return { ok: false, message: 'Format non supporté (PDF, JPG ou PNG).' }
  if (!(input.size > 0 && input.size <= MAX_DOCUMENT_BYTES)) return { ok: false, message: 'Fichier trop volumineux (20 Mo max).' }
  if (input.mimeType !== 'application/pdf' && input.size > MAX_IMAGE_BYTES) return { ok: false, message: 'Image trop volumineuse (5 Mo max) : envoyez un PDF.' }
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
  const path = `${quoteFolder(input.requestId)}${Date.now()}-${safeName}`
  const { data, error } = await ctx.db.storage.from('documents').createSignedUploadUrl(path)
  if (error || !data) return { ok: false, message: 'Envoi impossible, réessayez.' }
  return { ok: true, path, token: data.token }
}

/** Ajoute le devis déposé au dossier : Claude le lit, ses lignes chiffrées sont cochées, le montant suit. */
export async function addQuoteAction(input: { requestId: string; path: string }): Promise<QuoteActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const { requestId, path } = input
  const target = await editableRequest(ctx.db, requestId)
  if (target.error !== null) return { ok: false, message: target.error }
  if (typeof path !== 'string' || !path.startsWith(quoteFolder(requestId)) || path.includes('..')) return { ok: false, message: 'Devis introuvable.' }
  const store = ctx.db.storage.from('documents')
  const drop = () => store.remove([path]).catch(() => {})
  const { request } = target
  const type = request.document_type === 'facture' ? 'facture' : 'devis'
  let quoteId: string | null = null
  try {
    const quotes = await ensureQuotes(ctx.db, request)
    assertCanAdd(quotes, type)
    const { data: file, error } = await store.download(path)
    if (error || !file) return { ok: false, message: 'Devis introuvable : déposez-le à nouveau.' }
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(file.type) || file.size > MAX_DOCUMENT_BYTES) {
      await drop()
      return { ok: false, message: 'Format non supporté (PDF, JPG ou PNG).' }
    }
    const quote = await createQuote(ctx.db, { requestId, position: nextPosition(quotes), documentPath: path, documentType: type, createdBy: ctx.admin.userId })
    quoteId = quote.id
    const base64 = Buffer.from(await file.arrayBuffer()).toString('base64')
    const { readQuoteDocument } = await import('@/lib/quote-reading')
    const { lines, meta } = parseAnalysis(await readQuoteDocument(base64, file.type))
    if (lines.length === 0) {
      await deleteQuote(ctx.db, requestId, quote.id)
      await drop()
      return { ok: false, message: 'Aucune ligne de matériel trouvée sur ce document.' }
    }
    await saveQuoteLines(ctx.db, requestId, quote.id, lines, meta)
    const { note } = await afterChange(ctx.db, request)
    const label = quoteLabel({ document_type: type, document_number: meta.document_number, supplier_name: meta.supplier_name })
    await logAdminEvent(ctx.admin, { requestId, action: 'Devis ajouté au dossier', after: { quote_id: quote.id, lines: lines.length }, note: `${label}. ${note}` })
    refresh(requestId)
    return { ok: true, message: `${label} ajouté : ${lines.length} ligne${lines.length > 1 ? 's' : ''} lue${lines.length > 1 ? 's' : ''}. ${note}.` }
  } catch (err) {
    if (quoteId) await deleteQuote(ctx.db, requestId, quoteId).catch(() => null)
    await drop()
    if (err instanceof QuoteError) return { ok: false, message: err.message }
    console.error('[devis] ajout', err)
    return { ok: false, message: 'Lecture du devis impossible, réessayez.' }
  }
}

/** Écarte un devis (motif obligatoire) : ses lignes sont décochées, le montant baisse. */
export async function excludeQuoteAction(_: QuoteActionState, form: FormData): Promise<QuoteActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const requestId = String(form.get('requestId') ?? ''), quoteId = String(form.get('quoteId') ?? '')
  const target = await editableRequest(ctx.db, requestId)
  if (target.error !== null) return { ok: false, message: target.error }
  if (!isUuid(quoteId)) return { ok: false, message: 'Devis introuvable.' }
  try {
    const reason = parseExcludeReason(form.get('reason'))
    const quotes = await ensureQuotes(ctx.db, target.request)
    const quote = quotes.find(q => q.id === quoteId)
    if (!quote) return { ok: false, message: 'Devis introuvable.' }
    if (quotes.filter(q => !q.excluded_at).length <= 1) return { ok: false, message: 'C’est le dernier devis retenu : refusez plutôt le dossier.' }
    if (!(await excludeQuote(ctx.db, requestId, quoteId, ctx.admin.userId, reason))) return { ok: false, message: 'Ce devis est déjà écarté.' }
    const { note } = await afterChange(ctx.db, target.request)
    await logAdminEvent(ctx.admin, { requestId, action: 'Devis écarté', after: { quote_id: quoteId }, note: `${quoteLabel(quote)} : ${reason}. ${note}` })
    refresh(requestId)
    return { ok: true, message: `${quoteLabel(quote)} écarté. ${note}.` }
  } catch (err) {
    if (err instanceof QuoteError) return { ok: false, message: err.message }
    console.error('[devis] écart', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
}

/** Réintègre un devis écarté : ses lignes chiffrées sont recochées. */
export async function restoreQuoteAction(_: QuoteActionState, form: FormData): Promise<QuoteActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const requestId = String(form.get('requestId') ?? ''), quoteId = String(form.get('quoteId') ?? '')
  const target = await editableRequest(ctx.db, requestId)
  if (target.error !== null) return { ok: false, message: target.error }
  if (!isUuid(quoteId)) return { ok: false, message: 'Devis introuvable.' }
  try {
    const quote = (await loadQuotes(ctx.db, requestId)).find(q => q.id === quoteId)
    if (!quote) return { ok: false, message: 'Devis introuvable.' }
    if (!(await restoreQuote(ctx.db, requestId, quoteId))) return { ok: false, message: 'Ce devis est déjà retenu.' }
    const { note } = await afterChange(ctx.db, target.request)
    await logAdminEvent(ctx.admin, { requestId, action: 'Devis réintégré', after: { quote_id: quoteId }, note: `${quoteLabel(quote)}. ${note}` })
    refresh(requestId)
    return { ok: true, message: `${quoteLabel(quote)} réintégré. ${note}.` }
  } catch (err) {
    console.error('[devis] réintégration', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
}

/** Coche ou décoche une ligne d'un devis retenu. */
export async function toggleLineAction(input: { requestId: string; lineId: string; selected: boolean }): Promise<QuoteActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const target = await editableRequest(ctx.db, input.requestId)
  if (target.error !== null) return { ok: false, message: target.error }
  if (!isUuid(input.lineId)) return { ok: false, message: 'Ligne introuvable.' }
  try {
    await ensureQuotes(ctx.db, target.request)
    const before = dossierTotal(await loadQuotes(ctx.db, input.requestId), await loadQuoteLines(ctx.db, input.requestId))
    if (!(await setLineSelected(ctx.db, input.requestId, input.lineId, input.selected === true))) {
      return { ok: false, message: 'Ligne introuvable, ou son devis est écarté.' }
    }
    const { total, note } = await afterChange(ctx.db, target.request)
    await logAdminEvent(ctx.admin, {
      requestId: input.requestId, action: input.selected ? 'Ligne cochée' : 'Ligne décochée',
      before: { total: before }, after: { line_id: input.lineId, total }, note,
    })
    refresh(input.requestId)
    return { ok: true, message: `${note}.` }
  } catch (err) {
    console.error('[devis] ligne', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
}
