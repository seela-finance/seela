import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ALLOWED_MIME_TYPES } from '@/lib/documents'
import { READING_TOOL, READING_TOOL_NAME, readingPrompt, toPieceReading, type ReadingExpectation } from '@/lib/piece-reading'

const MODEL = 'claude-sonnet-5-5'

/**
 * Lit une pièce déjà déposée et enregistre la lecture (ai_check, period_end). Ne bloque jamais le dépôt :
 * sans clé, fichier illisible ou réponse inattendue, la pièce reste « En vérification » sans lecture.
 */
export async function readAndStorePiece(db: SupabaseClient, piece: { id: string; path: string; mimeType: string }, e: ReadingExpectation): Promise<void> {
  try {
    if (!process.env.ANTHROPIC_API_KEY) return
    const type = piece.mimeType
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(type)) return
    const { data: file, error } = await db.storage.from('documents').download(piece.path)
    if (error || !file) return
    const base64 = Buffer.from(await file.arrayBuffer()).toString('base64')
    const message = await new Anthropic().messages.create({
      model: MODEL,
      max_tokens: 1500,
      tools: [READING_TOOL],
      tool_choice: { type: 'tool', name: READING_TOOL_NAME },
      messages: [{
        role: 'user',
        content: [
          type === 'application/pdf'
            ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } }
            : { type: 'image', source: { type: 'base64', media_type: type as 'image/jpeg' | 'image/png' | 'image/webp', data: base64 } },
          { type: 'text', text: readingPrompt(e) },
        ],
      }],
    })
    const block = message.content.find(c => c.type === 'tool_use')
    if (!block || block.type !== 'tool_use') return
    const reading = toPieceReading(block.input, e)
    await db.from('company_documents').update({
      ai_check: reading.check,
      ...(reading.periodEnd ? { period_end: reading.periodEnd } : {}),
      updated_at: new Date().toISOString(),
    }).eq('id', piece.id)
  } catch (err) {
    console.error('[lecture pièce]', err instanceof Error ? err.message : err)
  }
}
