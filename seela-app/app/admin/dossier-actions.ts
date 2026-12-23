'use server'

import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logAdminEvent, requireAdmin, type Admin } from '@/lib/admin'
import { can } from '@/lib/admin-roles'
import { isUuid } from '@/lib/admin-request-detail'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { fetchRegistry, isSiren } from '@/lib/company-registry'
import { autoSituations, type Situation } from '@/lib/dossier'
import { completeIfReady, removeRequestPiece } from '@/lib/dossier-store'
import { attachTeamPiece, requestPiece, teamPieceUploadUrl } from '@/lib/pieces-ops'
import { companyContext, createDossier, inviteClient, quoteUploadUrl, readQuote, removeImports, type CompanyContext, type CreateResult, type QuoteReading } from '@/lib/dossier-ops'

// Lot 4 « Dossier assisté » (docs/dossier-assiste.md) : l'équipe crée le dossier après l'appel, invite le client,
// demande des pièces, dépose le devis reçu, met les relances en pause. Droit `decide_requests`, vérifié ici.

export type { CompanyContext, CreateResult, QuoteReading } from '@/lib/dossier-ops'

export type DossierActionState = { ok: boolean; message: string } | null

async function editor(): Promise<{ error: string } | { error: null; admin: Admin; db: SupabaseClient }> {
  const admin = await requireAdmin()
  if (!can(admin.role, 'decide_requests')) return { error: 'Votre rôle ne permet pas cette action.' }
  if (!isServiceRoleConfigured()) return { error: SERVICE_ROLE_MISSING_MESSAGE }
  return { error: null, admin, db: createAdminClient() }
}

const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim().slice(0, 1000)
const refresh = (requestId: string) => revalidatePath(`/admin/dossiers/${requestId}`)

export type CompanyLookup =
  | { ok: true; name: string | null; city: string | null; creationYear: number | null; legalForm: string | null; director: string | null; finances: { year: string; revenue: number | null; netResult: number | null } | null; active: boolean }
  | { ok: false; message: string }

/** Identité de la société au registre, pour le formulaire « Nouveau dossier ». */
export async function lookupCompanyAction(raw: string): Promise<CompanyLookup> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const siren = raw.replace(/\s+/g, '')
  if (!isSiren(siren)) return { ok: false, message: 'SIREN invalide : 9 chiffres.' }
  const registry = await fetchRegistry(siren)
  if (registry.status === 'not_found') return { ok: false, message: 'SIREN introuvable au registre.' }
  if (registry.status !== 'ok') return { ok: false, message: 'Registre indisponible : le dossier peut être créé quand même.' }
  const c = registry.company
  const year = c.createdOn ? Number(c.createdOn.slice(0, 4)) : null
  const director = c.directors.find(d => d.kind === 'person') ?? c.directors[0]
  const city = c.address?.match(/\d{5}\s+(.+)$/)?.[1] ?? null
  return {
    ok: true, name: c.name, city, creationYear: year && Number.isFinite(year) ? year : null, legalForm: c.legalForm,
    director: director ? `${director.name}${director.role ? `, ${director.role.toLowerCase()}` : ''}` : null,
    finances: c.finances[0] ?? null, active: c.active,
  }
}

// ─── « Nouveau dossier » à partir du devis reçu (logique : lib/dossier-ops.ts, partagée avec le MCP) ───────

/** Lien d'envoi signé (5 min) pour le devis à lire, dans un dossier propre à l'équipier ; le fichier est retiré après lecture. */
export async function quoteUploadUrlAction(input: { fileName: string; mimeType: string; size: number }): Promise<{ ok: true; path: string; token: string } | { ok: false; message: string }> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const r = await quoteUploadUrl(ctx, input)
  return r.ok ? { ok: true, path: r.path, token: r.token } : r
}

/** Lit le devis déposé avec Claude (un appel par dépôt), puis retire le fichier temporaire. */
export async function readQuoteAction(path: string): Promise<QuoteReading> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  try {
    return await readQuote(ctx, path)
  } finally {
    await removeImports(ctx, [path])
  }
}

export async function companyContextAction(raw: string): Promise<CompanyContext | null> {
  const ctx = await editor()
  return ctx.error !== null ? null : companyContext(ctx.db, raw)
}

/** Situations cochées d'office pour ce montant et cette société (affichage du formulaire). */
export async function autoSituationsAction(amount: number | null, creationYear: number | null): Promise<Situation[]> {
  return autoSituations({ amount, creationYear })
}

/** Crée le dossier (sans email). Le devis et l'invitation suivent, depuis le formulaire. */
export async function createDossierAction(form: FormData): Promise<CreateResult> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  return createDossier(ctx, form)
}

/** Lien d'envoi signé (5 min) pour déposer un fichier à la place du client, dans le dossier de sa société. */
export async function teamUploadUrlAction(input: { requestId: string; requestPieceId: string; fileName: string; mimeType: string; size: number }): Promise<{ ok: true; path: string; token: string } | { ok: false; message: string }> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const r = await teamPieceUploadUrl(ctx, input)
  return r.ok ? { ok: true, path: r.path, token: r.token } : r
}

/** Fichier déposé par l'équipe (reçu par email) : rattaché à la pièce demandée, validé d'office. */
export async function attachTeamPieceAction(input: { requestId: string; requestPieceId: string; path: string; fileName: string; mimeType: string; size: number }): Promise<DossierActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  return attachTeamPiece(ctx, input)
}

/** Envoie (ou renvoie) l'invitation : nouveau lien, email « Votre dossier est prêt ». */
export async function inviteClientAction(_: DossierActionState, form: FormData): Promise<DossierActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  return inviteClient(ctx, field(form, 'requestId'))
}

/** Demande une pièce de plus (motif facultatif, montré au client) ; email immédiat si le client est déjà invité. */
export async function addRequestPieceAction(_: DossierActionState, form: FormData): Promise<DossierActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const r = await requestPiece(ctx, field(form, 'requestId'), { kind: field(form, 'kind'), label: field(form, 'label'), reason: field(form, 'reason') })
  return { ok: r.ok, message: r.message }
}

/** Retire une pièce demandée : elle ne compte plus pour ce dossier. */
export async function removeRequestPieceAction(_: DossierActionState, form: FormData): Promise<DossierActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const { admin, db } = ctx
  const requestId = field(form, 'requestId'), pieceId = field(form, 'requestPieceId')
  if (!isUuid(requestId) || !isUuid(pieceId)) return { ok: false, message: 'Pièce introuvable.' }
  try {
    if (!(await removeRequestPiece(db, requestId, pieceId))) return { ok: false, message: 'Pièce déjà retirée.' }
    await logAdminEvent(admin, { requestId, action: 'Pièce retirée du dossier', after: { request_piece_id: pieceId } })
    await completeIfReady(db, requestId)
    refresh(requestId)
    return { ok: true, message: 'Pièce retirée du dossier.' }
  } catch (err) {
    console.error('[dossier] retrait', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
}

/** Met en pause ou relance les relances automatiques du dossier. */
export async function toggleRemindersAction(_: DossierActionState, form: FormData): Promise<DossierActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const { admin, db } = ctx
  const requestId = field(form, 'requestId'), pause = field(form, 'pause') === '1'
  if (!isUuid(requestId)) return { ok: false, message: 'Dossier introuvable.' }
  const { error } = await db.from('financing_requests').update({ reminders_paused_at: pause ? new Date().toISOString() : null }).eq('id', requestId)
  if (error) return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  await logAdminEvent(admin, { requestId, action: pause ? 'Relances en pause' : 'Relances reprises' })
  refresh(requestId)
  return { ok: true, message: pause ? 'Relances en pause.' : 'Relances reprises.' }
}
