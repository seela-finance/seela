import { NextResponse } from 'next/server'
import { clientRoute } from '@/lib/client-route'
import { removeClientQuote } from '@/lib/client-quotes'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Retirer un devis ajouté au brouillon : le devis, ses lignes et son fichier.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; quoteId: string }> }) {
  const { id, quoteId } = await params
  if (!UUID.test(quoteId)) return NextResponse.json({ error: 'Identifiant invalide' }, { status: 400 })
  return clientRoute(id, async ({ userId, db }) => {
    await removeClientQuote(db, userId, id, quoteId)
    return { ok: true }
  })
}
