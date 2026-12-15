import { NextResponse } from 'next/server'
import { createAdminClient, isServiceRoleConfigured } from '@/lib/supabase/admin'
import { loadShareContext, logShareEvent, sharedPath } from '@/lib/transmission-store'

// Téléchargement d'une pièce depuis le lien d'un financeur : vérifie que la pièce fait partie de ce dossier,
// note le téléchargement, puis redirige vers un lien de stockage d'une minute.
export const dynamic = 'force-dynamic'

export async function GET(req: Request, { params }: { params: Promise<{ token: string; docId: string }> }) {
  const { token, docId } = await params
  const gone = () => NextResponse.redirect(new URL(`/f/${encodeURIComponent(token)}`, req.url), 303)
  if (!isServiceRoleConfigured()) return gone()
  const db = createAdminClient()
  const ctx = await loadShareContext(db, token).catch(() => null)
  if (!ctx) return gone()
  const doc = sharedPath(ctx, docId)
  if (!doc) return gone()

  const name = doc.path.split('/').pop() ?? 'document'
  const { data, error } = await db.storage.from('documents').createSignedUrl(doc.path, 60, { download: name })
  if (error || !data?.signedUrl) return gone()
  await logShareEvent(db, ctx.linkId, 'download', doc.label, docId).catch(() => null)
  const res = NextResponse.redirect(data.signedUrl, 302)
  res.headers.set('Cache-Control', 'no-store')
  res.headers.set('Referrer-Policy', 'no-referrer')
  return res
}
