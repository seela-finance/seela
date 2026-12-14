'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES } from '@/lib/documents'
import { isAcceptedPiecePath, isPieceKind, PIECE_INFO } from '@/lib/pieces'
import { registerPiece, removeOwnPiece } from '@/lib/pieces-store'
import { emailTeamPieceDeposited, sendEmail } from '@/lib/email'
import { readAndStorePiece } from '@/lib/piece-reader'
import { loadActiveRequestPiece } from '@/lib/dossier-store'
import { ActivityError, parseActivity } from '@/lib/profile'

export type PieceActionResult = { ok: true } | { ok: false; message: string }
const FAIL: PieceActionResult = { ok: false, message: 'Enregistrement impossible, réessayez.' }

async function me() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !isServiceRoleConfigured()) return null
  const db = createAdminClient()
  const { data: contact } = await db.from('contacts').select('id, company_id, companies ( name )').eq('user_id', user.id).maybeSingle()
  const row = contact as unknown as { id: string; company_id: string | null; companies: { name: string } | null } | null
  return { user, db, companyId: row?.company_id ?? null, companyName: row?.companies?.name ?? null }
}

/**
 * Le fichier est déjà dans le bucket privé, sous le dossier du client (RLS du stockage) : on enregistre la pièce
 * et on prévient l'équipe. Le chemin doit rester sous `companies/<société>/pieces/` (ou l'ancien `<user>/pieces/`).
 */
export async function registerPieceAction(input: { kind: string; year?: number | null; path: string; fileName: string; mimeType: string; size: number; requestPieceId?: string | null }): Promise<PieceActionResult> {
  try {
    const ctx = await me()
    if (!ctx) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
    if (!ctx.companyId) return { ok: false, message: 'Indiquez d’abord votre entreprise.' }
    if (!isPieceKind(input.kind)) return { ok: false, message: 'Pièce inconnue.' }
    if (!isAcceptedPiecePath(input.path, { userId: ctx.user.id, companyId: ctx.companyId })) return { ok: false, message: 'Fichier invalide.' }
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(input.mimeType)) return { ok: false, message: 'Format non supporté (PDF, JPG ou PNG).' }
    if (!(input.size > 0 && input.size <= MAX_DOCUMENT_BYTES)) return { ok: false, message: 'Fichier trop volumineux (20 Mo max).' }

    // Pièce propre à un dossier assisté (lot 4) : rattachée à la pièce demandée, sur un dossier de la société du client
    let attach: { request_id: string; request_piece_id: string } | null = null
    if (PIECE_INFO[input.kind].perRequest) {
      const asked = typeof input.requestPieceId === 'string' && /^[0-9a-f-]{36}$/i.test(input.requestPieceId) ? await loadActiveRequestPiece(ctx.db, input.requestPieceId) : null
      if (!asked || asked.kind !== input.kind) return { ok: false, message: 'Cette pièce n’est plus demandée.' }
      const { data: req } = await ctx.db.from('financing_requests').select('id, user_id, company_id').eq('id', asked.request_id).maybeSingle()
      const r = req as { id: string; user_id: string | null; company_id: string | null } | null
      if (!r || r.user_id !== ctx.user.id || r.company_id !== ctx.companyId) return { ok: false, message: 'Dossier introuvable.' }
      attach = { request_id: r.id, request_piece_id: asked.id }
    }

    const year = input.kind === 'liasse' && Number.isInteger(input.year) && input.year! > 1990 && input.year! < 2100 ? input.year! : null
    const piece = await registerPiece(ctx.db, {
      company_id: ctx.companyId, kind: input.kind, path: input.path, period_end: year ? `${year}-12-31` : null,
      file_name: String(input.fileName ?? '').slice(0, 200) || null, mime_type: input.mimeType, size_bytes: Math.round(input.size), uploaded_by: ctx.user.id,
      ...(attach ?? {}),
    })
    // Claude lit la pièce tout de suite (bonne pièce, bonne société, bonne période) ; sans effet bloquant
    const { data: co } = await ctx.db.from('companies').select('siren').eq('id', ctx.companyId).maybeSingle()
    await readAndStorePiece(ctx.db, { id: piece.id, path: input.path, mimeType: input.mimeType }, {
      kind: input.kind, year, companyName: ctx.companyName, siren: (co as { siren?: string | null } | null)?.siren ?? null, today: new Date().toISOString().slice(0, 10),
    })
    // Une liasse déposée : le score et l'analyse crédit savent que les comptes sont là
    if (input.kind === 'liasse') await ctx.db.from('companies').update({ financial_docs_uploaded: true }).eq('id', ctx.companyId)

    // L'équipe contrôle la pièce : email, sans bloquer le dépôt s'il n'est pas parti
    await sendEmail(emailTeamPieceDeposited({ companyName: ctx.companyName ?? 'Société', pieceLabel: PIECE_INFO[input.kind].label, companyId: ctx.companyId })).catch(() => null)
    revalidatePath('/app/compte')
    revalidatePath('/app/dashboard')
    revalidatePath('/app/offres', 'layout')
    return { ok: true }
  } catch (err) {
    console.error('[compte pièce]', err)
    return FAIL
  }
}

/** Le client retire un dépôt encore en vérification ou refusé. */
export async function removePieceAction(id: string): Promise<PieceActionResult> {
  try {
    const ctx = await me()
    if (!ctx) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, message: 'Pièce introuvable.' }
    if (!(await removeOwnPiece(ctx.db, id, ctx.user.id))) return { ok: false, message: 'Cette pièce ne peut plus être retirée.' }
    revalidatePath('/app/compte')
    return { ok: true }
  } catch (err) {
    console.error('[compte pièce]', err)
    return FAIL
  }
}

/** Le client corrige l'activité de sa société (renseignée par l'équipe après l'appel). */
export async function saveActivityAction(_: { ok: boolean; message: string } | null, form: FormData): Promise<{ ok: boolean; message: string } | null> {
  try {
    const ctx = await me()
    if (!ctx) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
    if (!ctx.companyId) return { ok: false, message: 'Indiquez d’abord votre entreprise.' }
    const activity = parseActivity(form)
    const { error } = await ctx.db.from('companies').update(activity).eq('id', ctx.companyId)
    if (error) throw new Error(error.message)
    revalidatePath('/app/compte')
    return { ok: true, message: 'Activité enregistrée.' }
  } catch (err) {
    if (err instanceof ActivityError) return { ok: false, message: err.message }
    console.error('[profil activité]', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
}
