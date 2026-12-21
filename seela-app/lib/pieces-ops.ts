import 'server-only'
import { revalidatePath } from 'next/cache'
import { logAdminEvent } from '@/lib/admin'
import { isUuid } from '@/lib/admin-request-detail'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES, MAX_IMAGE_BYTES } from '@/lib/documents'
import {
  addRequestPiece, completeCompanyDossiers, completeIfReady, issueInvitationLink, loadActiveRequestPiece, loadAssistedRequest, loadDossierState,
} from '@/lib/dossier-store'
import { emailClientPieceRequested, sendEmail } from '@/lib/email'
import { readAndStorePiece } from '@/lib/piece-reader'
import { isPieceKind, PIECE_INFO, PIECE_STATUS_LABEL, pieceFolder, piecesToDo, teamProfilePiece, type PieceKind } from '@/lib/pieces'
import { RS } from '@/lib/status'
import type { OpResult, OpsCtx } from '@/lib/transmission-ops'

// Pièces d'un dossier préparé par l'équipe (lot 4, docs/dossier-assiste.md) : demander une pièce au client, déposer
// à sa place un fichier reçu par email. Partagé par l'admin (dossier-actions, pieces-actions) et le serveur MCP.
// L'appelant a vérifié le droit `decide_requests`.

export type UploadUrl = { ok: true; path: string; token: string; signedUrl: string } | { ok: false; message: string }

const refreshDossier = (requestId: string) => revalidatePath(`/admin/dossiers/${requestId}`)
const refreshCompany = (companyId: string) => {
  revalidatePath(`/admin/crm/societes/${companyId}`)
  revalidatePath('/admin/dossiers', 'layout')
}

export function checkFile(input: { mimeType: string; size: number }): string | null {
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(input.mimeType)) return 'Format non supporté (PDF, JPG ou PNG).'
  if (!(input.size > 0 && input.size <= MAX_DOCUMENT_BYTES)) return 'Fichier trop volumineux (20 Mo max).'
  if (input.mimeType !== 'application/pdf' && input.size > MAX_IMAGE_BYTES) return 'Image trop volumineuse (5 Mo max) : envoyez un PDF.'
  return null
}

const safeName = (fileName: string) => String(fileName ?? '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)

/**
 * Demande une pièce au client et, s'il a déjà été invité, le prévient tout de suite par email (avant l'invitation,
 * rien ne part : l'email d'invitation listera la pièce). Une pièce du profil déjà attendue par le dossier (la
 * dernière liasse, par exemple) n'est pas ajoutée une seconde fois : l'email sert alors de relance.
 */
export async function requestPiece(ctx: OpsCtx, requestId: string, input: { kind: string; label: string | null; reason: string | null }):
  Promise<OpResult & { emailed?: string | null }> {
  if (!isUuid(requestId) || !isPieceKind(input.kind)) return { ok: false, message: 'Pièce inconnue.' }
  const kind = input.kind as PieceKind
  const label = input.label?.trim().slice(0, 120) || null
  const reason = input.reason?.trim().slice(0, 300) || null
  if (kind === 'autre' && !label) return { ok: false, message: 'Donnez un nom à la pièce.' }
  const request = await loadAssistedRequest(ctx.db, requestId)
  if (!request || request.status !== RS.draft) return { ok: false, message: 'Ce dossier n’est plus en préparation.' }

  const profileKind = kind !== 'autre' && !PIECE_INFO[kind].perRequest
  const expected = profileKind ? (await loadDossierState(ctx.db, request)).checklist.required.find(r => r.kind === kind) : undefined
  if (expected && !piecesToDo([expected]).length) {
    return { ok: false, message: `${expected.label} : déjà ${PIECE_STATUS_LABEL[expected.status].toLowerCase()} sur ce dossier.` }
  }
  let pieceLabel = kind === 'autre' ? label! : expected?.label ?? PIECE_INFO[kind].label
  try {
    if (!expected) {
      await addRequestPiece(ctx.db, requestId, ctx.admin.userId, { kind, label: kind === 'autre' ? label : null, reason })
      await logAdminEvent(ctx.admin, { requestId, action: 'Pièce demandée', after: { piece: kind, label }, note: reason })
      // Pièce du profil : son libellé porte l'exercice attendu (« Liasse fiscale 2025 »)
      if (profileKind) pieceLabel = (await loadDossierState(ctx.db, request)).checklist.required.find(r => r.kind === kind)?.label ?? pieceLabel
    }
  } catch (err) {
    console.error('[dossier] pièce demandée', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
  refreshDossier(requestId)
  const added = expected ? 'déjà attendue sur le dossier' : 'ajoutée au dossier'

  if (!request.invited_at || !request.invited_email) {
    return { ok: true, message: `${pieceLabel} : ${added}. Le client n’est pas encore invité : aucun email, l’invitation la listera.`, emailed: null }
  }
  try {
    const email = emailClientPieceRequested({
      to: request.invited_email, pieceLabel, hint: expected?.hint ?? PIECE_INFO[kind].hint, reason,
      assetLabel: request.asset_label ?? 'votre équipement', link: await issueInvitationLink(ctx.db, request),
    })
    const sent = await sendEmail({ ...email, requestId, companyId: request.company_id ?? undefined })
    if (!sent.success) return { ok: true, message: `${pieceLabel} : ${added}, mais l’email au client n’est pas parti.`, emailed: null }
    await logAdminEvent(ctx.admin, { requestId, action: 'Pièce demandée par email au client', after: { piece: kind, label: pieceLabel, email: request.invited_email } })
    return { ok: true, message: `${pieceLabel} : ${added}, email envoyé à ${request.invited_email}.`, emailed: request.invited_email }
  } catch (err) {
    console.error('[dossier] email pièce demandée', err)
    return { ok: true, message: `${pieceLabel} : ${added}, mais l’email au client n’est pas parti.`, emailed: null }
  }
}

// ─── Pièce propre au dossier (devis, plan de financement…) ──────────────────

/** Lien d'envoi signé pour déposer à la place du client une pièce demandée pour ce dossier. */
export async function teamPieceUploadUrl(ctx: OpsCtx, input: { requestId: string; requestPieceId: string; fileName: string; mimeType: string; size: number }): Promise<UploadUrl> {
  if (!isUuid(input.requestId) || !isUuid(input.requestPieceId)) return { ok: false, message: 'Pièce introuvable.' }
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(input.mimeType)) return { ok: false, message: 'Format non supporté (PDF, JPG ou PNG).' }
  if (!(input.size > 0 && input.size <= MAX_DOCUMENT_BYTES)) return { ok: false, message: 'Fichier trop volumineux (20 Mo max).' }
  const piece = await loadActiveRequestPiece(ctx.db, input.requestPieceId)
  const request = await loadAssistedRequest(ctx.db, input.requestId)
  if (!piece || piece.request_id !== input.requestId || !request?.company_id) return { ok: false, message: 'Pièce introuvable.' }
  const path = `${pieceFolder(request.company_id)}${piece.kind}-${Date.now()}-${safeName(input.fileName)}`
  const { data, error } = await ctx.db.storage.from('documents').createSignedUploadUrl(path)
  if (error || !data) return { ok: false, message: 'Envoi impossible, réessayez.' }
  return { ok: true, path, token: data.token, signedUrl: data.signedUrl }
}

/** Fichier déposé par l'équipe (reçu par email) : rattaché à la pièce demandée, validé d'office. */
export async function attachTeamPiece(ctx: OpsCtx, input: { requestId: string; requestPieceId: string; path: string; fileName: string; mimeType: string; size: number }): Promise<OpResult> {
  try {
    const piece = await loadActiveRequestPiece(ctx.db, input.requestPieceId)
    const request = await loadAssistedRequest(ctx.db, input.requestId)
    if (!piece || piece.request_id !== input.requestId || !request?.company_id || !isPieceKind(piece.kind)) return { ok: false, message: 'Pièce introuvable.' }
    if (!input.path.startsWith(pieceFolder(request.company_id)) || input.path.includes('..')) return { ok: false, message: 'Fichier invalide.' }
    const now = new Date().toISOString()
    const { error } = await ctx.db.from('company_documents').insert({
      company_id: request.company_id, request_id: request.id, request_piece_id: piece.id, kind: piece.kind, status: 'validee',
      path: input.path, file_name: input.fileName.slice(0, 200), mime_type: input.mimeType, size_bytes: Math.round(input.size),
      uploaded_by: ctx.admin.userId, reviewed_by: ctx.admin.userId, reviewed_at: now,
    })
    if (error) throw new Error(error.message)
    await logAdminEvent(ctx.admin, { requestId: request.id, action: 'Pièce déposée par l’équipe', after: { piece: piece.kind } })
    await completeIfReady(ctx.db, request.id)
    refreshDossier(request.id)
    const { data: named } = await ctx.db.from('request_pieces').select('label').eq('id', piece.id).maybeSingle()
    return { ok: true, message: `${(named as { label: string | null } | null)?.label?.trim() || PIECE_INFO[piece.kind].label} : déposée et validée.` }
  } catch (err) {
    console.error('[dossier] dépôt équipe', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
}

// ─── Pièce du profil de la société (liasse, Kbis, situation…) ───────────────

export type ProfileUpload = { companyId: string; kind: string; year?: number | null; fileName: string; mimeType: string; size: number }

/** Lien d'envoi signé pour une pièce du profil que le client nous a envoyée, dans le dossier de sa société. */
export async function teamProfileUploadUrl(ctx: OpsCtx, input: ProfileUpload): Promise<UploadUrl> {
  const target = teamProfilePiece(input.kind, input.year)
  if (!isUuid(input.companyId) || !target) return { ok: false, message: 'Pièce inconnue.' }
  const invalid = checkFile(input)
  if (invalid) return { ok: false, message: invalid }
  const path = `${pieceFolder(input.companyId)}${target.kind}-${Date.now()}-${safeName(input.fileName)}`
  const { data, error } = await ctx.db.storage.from('documents').createSignedUploadUrl(path)
  if (error || !data) return { ok: false, message: 'Envoi impossible, réessayez.' }
  return { ok: true, path, token: data.token, signedUrl: data.signedUrl }
}

/**
 * Pièce du profil déposée par l'équipe : rangée dans le profil de la société (elle sert à tous ses dossiers),
 * validée d'office, puis lue par Claude pour la relecture.
 */
export async function attachTeamProfilePiece(ctx: OpsCtx, input: ProfileUpload & { path: string; requestId?: string | null }): Promise<OpResult> {
  const target = teamProfilePiece(input.kind, input.year)
  if (!isUuid(input.companyId) || !target) return { ok: false, message: 'Pièce inconnue.' }
  if (typeof input.path !== 'string' || !input.path.startsWith(pieceFolder(input.companyId)) || input.path.includes('..')) return { ok: false, message: 'Fichier invalide.' }
  const invalid = checkFile(input)
  if (invalid) return { ok: false, message: invalid }
  const requestId = input.requestId && isUuid(input.requestId) ? input.requestId : null
  try {
    const db = ctx.db
    const now = new Date().toISOString()
    const { data, error } = await db.from('company_documents').insert({
      company_id: input.companyId, kind: target.kind, status: 'validee', period_end: target.periodEnd,
      path: input.path, file_name: String(input.fileName ?? '').slice(0, 200) || null, mime_type: input.mimeType, size_bytes: Math.round(input.size),
      uploaded_by: ctx.admin.userId, reviewed_by: ctx.admin.userId, reviewed_at: now,
    }).select('id').single()
    if (error || !data) throw new Error(error?.message ?? 'insertion')
    const label = `${PIECE_INFO[target.kind].label}${target.year ? ` ${target.year}` : ''}`
    await logAdminEvent(ctx.admin, { requestId, action: 'Pièce déposée par l’équipe', after: { company_id: input.companyId, piece: target.kind, year: target.year } })
    // Lecture de Claude (bonne pièce, bonne société, bonne période) : elle n'empêche jamais le dépôt
    const { data: co } = await db.from('companies').select('name, siren').eq('id', input.companyId).maybeSingle()
    const company = co as { name: string | null; siren: string | null } | null
    await readAndStorePiece(db, { id: (data as { id: string }).id, path: input.path, mimeType: input.mimeType }, {
      kind: target.kind, year: target.year, companyName: company?.name ?? null, siren: company?.siren ?? null, today: now.slice(0, 10),
    })
    // Une liasse déposée : le score et l'analyse crédit savent que les comptes sont là
    if (target.kind === 'liasse') await db.from('companies').update({ financial_docs_uploaded: true }).eq('id', input.companyId)
    await completeCompanyDossiers(db, input.companyId)
    refreshCompany(input.companyId)
    if (requestId) refreshDossier(requestId)
    return { ok: true, message: `${label} : déposée et validée.` }
  } catch (err) {
    console.error('[pièces] dépôt équipe', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
}
