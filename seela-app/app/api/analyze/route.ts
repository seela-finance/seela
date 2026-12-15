import type { SupabaseClient } from '@supabase/supabase-js'
import { clientRoute } from '@/lib/client-route'
import { ClientActionError } from '@/lib/client-workflow'
import { fetchOwnDocument, DocumentError } from '@/lib/documents'
import { supabaseDraftStore } from '@/lib/draft-store'
import { analyzeDraft } from '@/lib/draft-workflow'
import { readQuoteDocument } from '@/lib/quote-reading'

// Un long devis peut demander plusieurs minutes d'analyse
export const maxDuration = 300

async function askClaude(db: SupabaseClient, documentUrl: string, userId: string): Promise<unknown> {
  // Le type du fichier est celui enregistré au dépôt
  const { base64, type } = await fetchOwnDocument(db, documentUrl, null, userId)
  return readQuoteDocument(base64, type)
}

// Analyse le document d'un brouillon et enregistre ses lignes ; le document est lu en base, jamais fourni par le navigateur.
export async function POST(req: Request) {
  const body = ((await req.json().catch(() => null)) ?? {}) as { requestId?: unknown }
  const id = typeof body.requestId === 'string' ? body.requestId : ''
  return clientRoute(id, async ({ userId, db }) => {
    try {
      return await analyzeDraft(supabaseDraftStore(db), userId, id, url => askClaude(db, url, userId))
    } catch (err) {
      if (err instanceof ClientActionError) throw err
      if (err instanceof DocumentError) throw new ClientActionError(err.message, err.status)
      console.error('Analyze error:', err)
      throw new ClientActionError('Analyse échouée, veuillez réessayer', 500)
    }
  })
}
