'use server'

import type { SupabaseClient } from '@supabase/supabase-js'
import { logAdminEvent, requireAdmin, type Admin } from '@/lib/admin'
import { can } from '@/lib/admin-roles'
import { isUuid } from '@/lib/admin-request-detail'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { latestLink, loadSubmission } from '@/lib/transmission-store'
import { LINK_DAYS } from '@/lib/transmission'
import {
  addSubmission, attachCreditNote, createLink, creditNoteUploadUrl, linkMessage, markSent, recordResponse, refreshRequest,
  type LinkMessage,
} from '@/lib/transmission-ops'

// Lot 5 « Transmission » (docs/transmission.md) : financeurs d'un dossier, liens de partage que l'équipe envoie
// elle-même, réponses. Aucun email ne part d'ici. Droit `decide_requests`, vérifié dans chaque action.

export type TransmissionState = { ok: boolean; message: string } | null
export type { LinkMessage }

async function editor(): Promise<{ error: string } | { error: null; admin: Admin; db: SupabaseClient }> {
  const admin = await requireAdmin()
  if (!can(admin.role, 'decide_requests')) return { error: 'Votre rôle ne permet pas cette action.' }
  if (!isServiceRoleConfigured()) return { error: SERVICE_ROLE_MISSING_MESSAGE }
  return { error: null, admin, db: createAdminClient() }
}

const refresh = refreshRequest

async function touch(db: SupabaseClient, submissionId: string, values: Record<string, unknown>) {
  const { error } = await db.from('request_submissions').update({ ...values, updated_at: new Date().toISOString() }).eq('id', submissionId)
  if (error) throw new Error(error.message)
}

/** Ajoute un financeur au dossier. */
export async function addSubmissionAction(requestId: string, leaserId: string): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const r = await addSubmission(ctx, requestId, leaserId)
  return { ok: r.ok, message: r.message }
}

/** Retire un financeur tant que rien ne lui a été envoyé. */
export async function removeSubmissionAction(submissionId: string): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const sub = isUuid(submissionId) ? await loadSubmission(ctx.db, submissionId) : null
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  if (sub.status !== 'pending') return { ok: false, message: 'Déjà envoyé : notez plutôt la réponse.' }
  await ctx.db.from('request_submissions').delete().eq('id', submissionId).eq('status', 'pending')
  await logAdminEvent(ctx.admin, { action: 'Financeur retiré du dossier', requestId: sub.request_id, leaserId: sub.leaser_id })
  refresh(sub.request_id)
  return { ok: true, message: 'Financeur retiré.' }
}

/** Crée un lien (le précédent est révoqué) et renvoie le message à copier. */
export async function createLinkAction(submissionId: string): Promise<LinkMessage> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  return createLink(ctx, submissionId)
}

/** Lien actif et message, pour le recopier. */
export async function linkMessageAction(submissionId: string): Promise<LinkMessage> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  return linkMessage(ctx, submissionId)
}

/** L'équipe a envoyé le lien (ou saisi le dossier dans le portail) : les rappels partent de maintenant. */
export async function markSentAction(submissionId: string, externalRef = ''): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  return markSent(ctx, submissionId, externalRef)
}

export async function recordResponseAction(submissionId: string, response: string, note: string): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  return recordResponse(ctx, submissionId, response, note)
}

/** Prolonge le lien actif (ou expiré, non révoqué) de 30 jours à partir d'aujourd'hui. */
export async function extendLinkAction(submissionId: string): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const sub = isUuid(submissionId) ? await loadSubmission(ctx.db, submissionId) : null
  const link = sub ? await latestLink(ctx.db, submissionId) : null
  if (!sub || !link || link.revoked_at) return { ok: false, message: 'Aucun lien à prolonger : créez-en un.' }
  const expires = new Date(Date.now() + LINK_DAYS * 86400_000).toISOString()
  await ctx.db.from('share_links').update({ expires_at: expires }).eq('id', link.id)
  await logAdminEvent(ctx.admin, { action: 'Lien de partage prolongé', requestId: sub.request_id, leaserId: sub.leaser_id, after: { expires_at: expires } })
  refresh(sub.request_id)
  return { ok: true, message: 'Lien prolongé de 30 jours.' }
}

export async function revokeLinkAction(submissionId: string): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const sub = isUuid(submissionId) ? await loadSubmission(ctx.db, submissionId) : null
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  await ctx.db.from('share_links').update({ revoked_at: new Date().toISOString() }).eq('submission_id', submissionId).is('revoked_at', null)
  await logAdminEvent(ctx.admin, { action: 'Lien de partage révoqué', requestId: sub.request_id, leaserId: sub.leaser_id })
  refresh(sub.request_id)
  return { ok: true, message: 'Lien révoqué : il ne s’ouvre plus.' }
}

/** Montrer ou non la lecture d'everlease au financeur (après relecture par l'équipe). */
export async function shareAnalysisAction(submissionId: string, on: boolean): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const sub = isUuid(submissionId) ? await loadSubmission(ctx.db, submissionId) : null
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  await touch(ctx.db, submissionId, { share_analysis: !!on })
  await logAdminEvent(ctx.admin, { action: on ? 'Lecture d’everlease montrée au financeur' : 'Lecture d’everlease retirée du lien', requestId: sub.request_id, leaserId: sub.leaser_id })
  refresh(sub.request_id)
  return { ok: true, message: on ? 'La lecture apparaît sur le lien.' : 'La lecture n’apparaît plus sur le lien.' }
}

export async function creditNoteUploadUrlAction(input: { submissionId: string; fileName: string; mimeType: string; size: number }): Promise<{ ok: true; path: string; token: string } | { ok: false; message: string }> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const r = await creditNoteUploadUrl(ctx, input)
  return r.ok ? { ok: true, path: r.path, token: r.token } : r
}

export async function attachCreditNoteAction(input: { submissionId: string; path: string; fileName: string }): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  return attachCreditNote(ctx, input)
}
