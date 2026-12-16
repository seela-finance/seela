import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ClientActionError } from '@/lib/client-workflow'
import { documentPath, DocumentError, fetchOwnDocument } from '@/lib/documents'
import { supabaseDraftStore } from '@/lib/draft-store'
import { ownedDraft, parseAnalysis, removePathQuietly } from '@/lib/draft-workflow'
import { readQuoteDocument } from '@/lib/quote-reading'
import { assertCanAdd, nextPosition, QuoteError, type RequestQuote } from '@/lib/request-quotes'
import { createQuote, deleteQuote, ensureQuotes, loadQuoteRequest, saveQuoteLines, syncRequestFromQuotes, type QuoteLineRow } from '@/lib/request-quotes-store'

// Plusieurs devis par dossier, côté client (brouillon) : ajouter un devis lu par l'IA, ou en retirer un.
// Le premier devis reste celui de l'étape « Document » : il se change là, pas ici.

const asClientError = (err: unknown): never => {
  if (err instanceof QuoteError) throw new ClientActionError(err.message, err.status)
  if (err instanceof DocumentError) throw new ClientActionError(err.message, err.status)
  throw err
}

/** Ajoute un devis au brouillon et enregistre ses lignes lues par l'IA. Sans ligne lisible, rien n'est gardé. */
export async function addClientQuote(
  db: SupabaseClient, userId: string, requestId: string, documentUrl: unknown,
  read: (base64: string, type: string) => Promise<unknown> = readQuoteDocument,
): Promise<{ quote: RequestQuote; items: QuoteLineRow[] }> {
  const store = supabaseDraftStore(db)
  await ownedDraft(store, userId, requestId)
  const path = documentPath(documentUrl, userId)
  if (!path) throw new ClientActionError('Document invalide.', 400)
  const request = await loadQuoteRequest(db, requestId)
  if (!request?.document_url) throw new ClientActionError('Déposez d’abord le premier devis.', 400)

  const quotes = await ensureQuotes(db, request)
  const type = request.document_type === 'facture' ? 'facture' : 'devis'
  try {
    assertCanAdd(quotes, type)
  } catch (err) {
    await removePathQuietly(store, path, userId)
    asClientError(err)
  }

  const quote = await createQuote(db, { requestId, position: nextPosition(quotes), documentPath: path, documentType: type, createdBy: userId })
  try {
    const { base64, type: mime } = await fetchOwnDocument(db, documentUrl, null, userId)
    const { lines, meta } = parseAnalysis(await read(base64, mime))
    if (lines.length === 0) throw new ClientActionError('Aucun équipement à financer n’a été trouvé dans ce devis.', 422)
    const items = await saveQuoteLines(db, requestId, quote.id, lines, meta)
    await syncRequestFromQuotes(db, request)
    return { quote: { ...quote, ...meta }, items }
  } catch (err) {
    await deleteQuote(db, requestId, quote.id).catch(() => null)
    await removePathQuietly(store, path, userId)
    if (err instanceof ClientActionError) throw err
    if (err instanceof DocumentError) throw new ClientActionError(err.message, err.status)
    console.error('[devis] lecture échouée', err)
    throw new ClientActionError('Lecture du devis échouée, réessayez.', 500)
  }
}

/** Retire un devis ajouté (brouillon) : le devis, ses lignes et son fichier sont supprimés. */
export async function removeClientQuote(db: SupabaseClient, userId: string, requestId: string, quoteId: string) {
  const store = supabaseDraftStore(db)
  await ownedDraft(store, userId, requestId)
  const request = await loadQuoteRequest(db, requestId)
  if (!request) throw new ClientActionError('Dossier introuvable.', 404)
  const quotes = await ensureQuotes(db, request)
  const index = quotes.findIndex(q => q.id === quoteId)
  if (index < 0) throw new ClientActionError('Devis introuvable.', 404)
  if (index === 0) throw new ClientActionError('Le premier devis se change à l’étape « Document ».', 400)
  const removed = await deleteQuote(db, requestId, quoteId)
  if (removed?.document_path && removed.document_path !== documentPath(request.document_url, userId)) {
    await removePathQuietly(store, removed.document_path, userId)
  }
  await syncRequestFromQuotes(db, request)
}
