'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { ensureAssistedDeal, findCompanyOpenDeal, syncDealStage, type OpenDeal } from '@/lib/hubspot-sync'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logAdminEvent, requireAdmin, type Admin } from '@/lib/admin'
import { can } from '@/lib/admin-roles'
import { isUuid } from '@/lib/admin-request-detail'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { fetchRegistry, isSiren } from '@/lib/company-registry'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES, MAX_IMAGE_BYTES } from '@/lib/documents'
import { quotePrefill, type QuotePrefill } from '@/lib/quote-prefill'
import { STAGE_LABEL, stageKey } from '@/lib/hubspot-deals'
import { autoSituations, DossierInputError, parseAssistedInput, type Situation } from '@/lib/dossier'
import {
  addRequestPiece, completeIfReady, createAssistedDossier, inviteAssistedClient, loadActiveRequestPiece, loadAssistedRequest, removeRequestPiece,
} from '@/lib/dossier-store'
import { isPieceKind, PIECE_INFO, pieceFolder } from '@/lib/pieces'
import { RS } from '@/lib/status'

// Lot 4 « Dossier assisté » (docs/dossier-assiste.md) : l'équipe crée le dossier après l'appel, invite le client,
// demande des pièces, dépose le devis reçu, met les relances en pause. Droit `decide_requests`, vérifié ici.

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

// ─── « Nouveau dossier » à partir du devis reçu ─────────────────────────────

const importFolder = (adminId: string) => `imports/${adminId}/`

/** Lien d'envoi signé (5 min) pour le devis à lire, dans un dossier propre à l'équipier ; le fichier est retiré après lecture. */
export async function quoteUploadUrlAction(input: { fileName: string; mimeType: string; size: number }): Promise<{ ok: true; path: string; token: string } | { ok: false; message: string }> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(input.mimeType)) return { ok: false, message: 'Format non supporté (PDF, JPG ou PNG).' }
  if (!(input.size > 0 && input.size <= MAX_DOCUMENT_BYTES)) return { ok: false, message: 'Fichier trop volumineux (20 Mo max).' }
  if (input.mimeType !== 'application/pdf' && input.size > MAX_IMAGE_BYTES) return { ok: false, message: 'Image trop volumineuse (5 Mo max) : envoyez un PDF.' }
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
  const path = `${importFolder(ctx.admin.userId)}${Date.now()}-${safeName}`
  const { data, error } = await ctx.db.storage.from('documents').createSignedUploadUrl(path)
  if (error || !data) return { ok: false, message: 'Envoi impossible, réessayez.' }
  return { ok: true, path, token: data.token }
}

export type QuoteReading = { ok: true; prefill: QuotePrefill } | { ok: false; message: string }

/** Lit le devis déposé avec Claude (un appel par dépôt), puis retire le fichier temporaire. */
export async function readQuoteAction(path: string): Promise<QuoteReading> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  if (typeof path !== 'string' || !path.startsWith(importFolder(ctx.admin.userId)) || path.includes('..')) return { ok: false, message: 'Devis introuvable.' }
  const store = ctx.db.storage.from('documents')
  try {
    const { data: file, error } = await store.download(path)
    if (error || !file) return { ok: false, message: 'Devis introuvable : déposez-le à nouveau.' }
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(file.type) || file.size > MAX_DOCUMENT_BYTES) return { ok: false, message: 'Format non supporté (PDF, JPG ou PNG).' }
    const base64 = Buffer.from(await file.arrayBuffer()).toString('base64')
    const { readQuoteDocument } = await import('@/lib/quote-reading')
    const prefill = quotePrefill(await readQuoteDocument(base64, file.type))
    if (prefill.lines.length === 0) return { ok: false, message: 'Aucune ligne de matériel trouvée sur ce document : remplissez le formulaire à la main.' }
    await logAdminEvent(ctx.admin, { action: 'Devis lu par Claude (nouveau dossier)', after: { lines: prefill.lines.length, kind: prefill.documentKind } })
      .catch(err => console.error('[dossier] journal de la lecture', err))
    return { ok: true, prefill }
  } catch (err) {
    console.error('[dossier] lecture du devis', err)
    return { ok: false, message: 'Lecture impossible : remplissez le formulaire à la main, le devis reste joint.' }
  } finally {
    await store.remove([path]).catch(() => {})
  }
}

/** Ce qui existe déjà pour cette société : un dossier encore ouvert, une affaire HubSpot ouverte sans dossier. */
export type CompanyContext = {
  openDossier: { id: string; label: string } | null
  deal: (OpenDeal & { stageLabel: string | null }) | null
  hubspotUnavailable: boolean
}

export async function companyContextAction(raw: string): Promise<CompanyContext | null> {
  const ctx = await editor()
  if (ctx.error !== null) return null
  const siren = raw.replace(/\s+/g, '')
  if (!isSiren(siren)) return null
  const { db } = ctx
  let openDossier: CompanyContext['openDossier'] = null
  const { data: company } = await db.from('companies').select('id').eq('siren', siren).maybeSingle()
  if (company) {
    const { data: open } = await db.from('financing_requests').select('id, asset_label, total_amount')
      .eq('company_id', (company as { id: string }).id)
      .not('status', 'in', `(${RS.active},${RS.refused},${RS.leaser_confirmed})`)
      .or(`status.neq.${RS.draft},assisted_at.not.is.null`)
      .order('created_at', { ascending: false }).limit(1)
    const r = (open ?? [])[0] as { id: string; asset_label: string | null; total_amount: number | string | null } | undefined
    if (r) openDossier = { id: r.id, label: [r.asset_label, r.total_amount != null ? `${Math.round(Number(r.total_amount)).toLocaleString('fr-FR')} € HT` : null].filter(Boolean).join(' · ') || 'Dossier' }
  }
  let deal: CompanyContext['deal'] = null
  let hubspotUnavailable = false
  try {
    const found = await findCompanyOpenDeal(db, siren)
    if (found) { const key = stageKey(found.stage); deal = { ...found, stageLabel: key ? STAGE_LABEL[key] : null } }
  } catch (err) {
    console.error('[dossier] affaire HubSpot de la société', err)
    hubspotUnavailable = true
  }
  return { openDossier, deal, hubspotUnavailable }
}

/** Situations cochées d'office pour ce montant et cette société (affichage du formulaire). */
export async function autoSituationsAction(amount: number | null, creationYear: number | null): Promise<Situation[]> {
  return autoSituations({ amount, creationYear })
}

export type CreateResult = { ok: true; requestId: string; companyId: string; devisPieceId: string | null } | { ok: false; message: string }

/** Crée le dossier (sans email). Le devis et l'invitation suivent, depuis le formulaire. */
export async function createDossierAction(form: FormData): Promise<CreateResult> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const { admin, db } = ctx
  try {
    const { data: team } = await db.from('admins').select('user_id')
    const input = parseAssistedInput(form, ((team ?? []) as { user_id: string }[]).map(t => t.user_id))
    const created = await createAssistedDossier(db, admin.userId, input)
    // Le fichier reçu rejoint le devis, ou la facture d'origine pour une facture en lease-back
    const attachKind = form.get('attachKind') === 'facture_origine' && input.leaseBack ? 'facture_origine' : 'devis'
    const { data: devis } = await db.from('request_pieces').select('id').eq('request_id', created.requestId).eq('kind', attachKind).is('removed_at', null).maybeSingle()
    // HubSpot : l'affaire importée avance à « Dossier à monter » ; sans affaire, elle est créée
    after(async () => {
      if (!input.hubspotDealId) await ensureAssistedDeal(db, created.requestId, process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.everlease.fr')
      await syncDealStage(db, created.requestId)
    })
    await logAdminEvent(admin, { requestId: created.requestId, action: 'Dossier créé par l’équipe', after: { company_id: created.companyId, amount: input.amount, situations: input.situations, devis_lu: input.quote ? input.quote.lines.length : null } })
    revalidatePath('/admin')
    return { ok: true, requestId: created.requestId, companyId: created.companyId, devisPieceId: (devis as { id: string } | null)?.id ?? null }
  } catch (err) {
    if (err instanceof DossierInputError) return { ok: false, message: err.message }
    console.error('[dossier] création', err)
    return { ok: false, message: 'Création impossible, réessayez.' }
  }
}

/** Lien d'envoi signé (5 min) pour déposer un fichier à la place du client, dans le dossier de sa société. */
export async function teamUploadUrlAction(input: { requestId: string; requestPieceId: string; fileName: string; mimeType: string; size: number }): Promise<{ ok: true; path: string; token: string } | { ok: false; message: string }> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  if (!isUuid(input.requestId) || !isUuid(input.requestPieceId)) return { ok: false, message: 'Pièce introuvable.' }
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(input.mimeType)) return { ok: false, message: 'Format non supporté (PDF, JPG ou PNG).' }
  if (!(input.size > 0 && input.size <= MAX_DOCUMENT_BYTES)) return { ok: false, message: 'Fichier trop volumineux (20 Mo max).' }
  const piece = await loadActiveRequestPiece(ctx.db, input.requestPieceId)
  const request = await loadAssistedRequest(ctx.db, input.requestId)
  if (!piece || piece.request_id !== input.requestId || !request?.company_id) return { ok: false, message: 'Pièce introuvable.' }
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
  const path = `${pieceFolder(request.company_id)}${piece.kind}-${Date.now()}-${safeName}`
  const { data, error } = await ctx.db.storage.from('documents').createSignedUploadUrl(path)
  if (error || !data) return { ok: false, message: 'Envoi impossible, réessayez.' }
  return { ok: true, path, token: data.token }
}

/** Fichier déposé par l'équipe (reçu par email) : rattaché à la pièce demandée, validé d'office. */
export async function attachTeamPieceAction(input: { requestId: string; requestPieceId: string; path: string; fileName: string; mimeType: string; size: number }): Promise<DossierActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const { admin, db } = ctx
  try {
    const piece = await loadActiveRequestPiece(db, input.requestPieceId)
    const request = await loadAssistedRequest(db, input.requestId)
    if (!piece || piece.request_id !== input.requestId || !request?.company_id || !isPieceKind(piece.kind)) return { ok: false, message: 'Pièce introuvable.' }
    if (!input.path.startsWith(pieceFolder(request.company_id)) || input.path.includes('..')) return { ok: false, message: 'Fichier invalide.' }
    const now = new Date().toISOString()
    const { error } = await db.from('company_documents').insert({
      company_id: request.company_id, request_id: request.id, request_piece_id: piece.id, kind: piece.kind, status: 'validee',
      path: input.path, file_name: input.fileName.slice(0, 200), mime_type: input.mimeType, size_bytes: Math.round(input.size),
      uploaded_by: admin.userId, reviewed_by: admin.userId, reviewed_at: now,
    })
    if (error) throw new Error(error.message)
    await logAdminEvent(admin, { requestId: request.id, action: 'Pièce déposée par l’équipe', after: { piece: piece.kind } })
    await completeIfReady(db, request.id)
    refresh(request.id)
    return { ok: true, message: `${PIECE_INFO[piece.kind].label} : déposée et validée.` }
  } catch (err) {
    console.error('[dossier] dépôt équipe', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
}

/** Envoie (ou renvoie) l'invitation : nouveau lien, email « Votre dossier est prêt ». */
export async function inviteClientAction(_: DossierActionState, form: FormData): Promise<DossierActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const { admin, db } = ctx
  const requestId = field(form, 'requestId')
  if (!isUuid(requestId)) return { ok: false, message: 'Dossier introuvable.' }
  try {
    const request = await loadAssistedRequest(db, requestId)
    if (!request || request.status !== RS.draft) return { ok: false, message: 'Ce dossier n’est plus en préparation.' }
    if (!request.invited_email) return { ok: false, message: 'Aucun email de contact sur ce dossier.' }
    const { sent } = await inviteAssistedClient(db, request)
    await logAdminEvent(admin, { requestId, action: request.invited_at ? 'Invitation renvoyée' : 'Invitation envoyée', after: { email: request.invited_email } })
    refresh(requestId)
    return sent ? { ok: true, message: `Invitation envoyée à ${request.invited_email}.` } : { ok: false, message: 'Lien créé, mais l’email n’est pas parti : réessayez.' }
  } catch (err) {
    console.error('[dossier] invitation', err)
    return { ok: false, message: 'Envoi impossible, réessayez.' }
  }
}

/** Demande une pièce de plus (motif facultatif, montré au client). */
export async function addRequestPieceAction(_: DossierActionState, form: FormData): Promise<DossierActionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const { admin, db } = ctx
  const requestId = field(form, 'requestId'), kind = field(form, 'kind')
  const label = field(form, 'label').slice(0, 120) || null, reason = field(form, 'reason').slice(0, 300) || null
  if (!isUuid(requestId) || !isPieceKind(kind)) return { ok: false, message: 'Pièce inconnue.' }
  if (kind === 'autre' && !label) return { ok: false, message: 'Donnez un nom à la pièce.' }
  const request = await loadAssistedRequest(db, requestId)
  if (!request || request.status !== RS.draft) return { ok: false, message: 'Ce dossier n’est plus en préparation.' }
  try {
    await addRequestPiece(db, requestId, admin.userId, { kind, label: kind === 'autre' ? label : null, reason })
    await logAdminEvent(admin, { requestId, action: 'Pièce demandée', after: { piece: kind, label }, note: reason })
    refresh(requestId)
    return { ok: true, message: `${kind === 'autre' ? label : PIECE_INFO[kind].label} : demandée au client.` }
  } catch (err) {
    console.error('[dossier] pièce demandée', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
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
