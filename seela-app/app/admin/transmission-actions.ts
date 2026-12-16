'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { syncDealStage } from '@/lib/hubspot-sync'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logAdminEvent, requireAdmin, type Admin } from '@/lib/admin'
import { can } from '@/lib/admin-roles'
import { isUuid } from '@/lib/admin-request-detail'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { MAX_DOCUMENT_BYTES } from '@/lib/documents'
import {
  createShareLink, creditNoteFolder, ensureSubmission, latestLink, loadShareContext, loadSubmission, shareUrl,
} from '@/lib/transmission-store'
import { LINK_DAYS, RESPONSE_LABEL, isResponse, leaserMessage, leaserSubject, linkActive } from '@/lib/transmission'

// Lot 5 « Transmission » (docs/transmission.md) : financeurs d'un dossier, liens de partage que l'équipe envoie
// elle-même, réponses. Aucun email ne part d'ici. Droit `decide_requests`, vérifié dans chaque action.

export type TransmissionState = { ok: boolean; message: string } | null
export type LinkMessage = { ok: true; url: string; subject: string; message: string; expiresAt: string; contact: string | null; leaser: string } | { ok: false; message: string }

async function editor(): Promise<{ error: string } | { error: null; admin: Admin; db: SupabaseClient }> {
  const admin = await requireAdmin()
  if (!can(admin.role, 'decide_requests')) return { error: 'Votre rôle ne permet pas cette action.' }
  if (!isServiceRoleConfigured()) return { error: SERVICE_ROLE_MISSING_MESSAGE }
  return { error: null, admin, db: createAdminClient() }
}

const refresh = (requestId: string) => {
  revalidatePath(`/admin/dossiers/${requestId}`)
  revalidatePath('/admin/a-suivre')
  // Affaire HubSpot : envoyé, accord ou refus d'un financeur
  after(() => syncDealStage(createAdminClient(), requestId))
}

async function touch(db: SupabaseClient, submissionId: string, values: Record<string, unknown>) {
  const { error } = await db.from('request_submissions').update({ ...values, updated_at: new Date().toISOString() }).eq('id', submissionId)
  if (error) throw new Error(error.message)
}

/** Ajoute un financeur au dossier. */
export async function addSubmissionAction(requestId: string, leaserId: string): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  if (!isUuid(requestId) || !isUuid(leaserId)) return { ok: false, message: 'Financeur introuvable.' }
  const { data: request } = await ctx.db.from('financing_requests').select('status, assisted_at').eq('id', requestId).maybeSingle()
  const r = request as { status: string; assisted_at: string | null } | null
  // Brouillon d'un client : rien à transmettre. Dossier préparé par l'équipe : transmissible avant d'être complet
  if (!r || (r.status === 'draft' && !r.assisted_at)) return { ok: false, message: 'Le dossier n’est pas encore complet.' }
  try {
    await ensureSubmission(ctx.db, requestId, leaserId, ctx.admin.userId)
    await logAdminEvent(ctx.admin, { action: 'Financeur ajouté au dossier', requestId, leaserId })
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Ajout impossible.' }
  }
  refresh(requestId)
  return { ok: true, message: 'Financeur ajouté.' }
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

async function buildMessage(db: SupabaseClient, linkId: string, senderName: string): Promise<LinkMessage> {
  const url = shareUrl(linkId)
  const token = url.split('/f/')[1]
  const share = await loadShareContext(db, token)
  if (!share) return { ok: false, message: 'Le lien n’est pas actif pour ce dossier.' }
  const asset = share.request.asset_label
    ?? (share.request.line_items ?? []).filter(l => l.selected !== false && l.description).map(l => l.description!).slice(0, 2).join(' et ')
    ?? 'Équipement'
  const input = {
    contactName: share.leaserContact,
    companyName: share.company?.name ?? 'la société',
    city: share.company?.address?.match(/\d{5}\s+([^,]+)$/)?.[1]?.trim() ?? null,
    legalForm: share.company?.legal_form ?? null,
    assetLabel: asset || 'équipement',
    // Plusieurs devis : tous les fournisseurs retenus ; sinon celui du dossier
    supplierName: share.suppliers.length > 1 ? share.suppliers.join(", ") : share.request.supplier_name,
    amount: share.request.total_amount != null ? Number(share.request.total_amount) : null,
    durationMonths: share.request.duration_months,
    pieces: [...share.docs.materiel, ...share.docs.societe].map(d => d.label.split(' · ')[0]).slice(0, 8),
    withNote: Boolean(share.submission.credit_note_path),
    withAnalysis: Boolean(share.analysis),
    link: url,
    expiresAt: share.expiresAt,
    senderName: senderName.split(/\s+/)[0] || senderName,
  }
  return {
    ok: true, url, expiresAt: share.expiresAt, contact: share.leaserContact, leaser: share.leaserName,
    subject: leaserSubject(input), message: leaserMessage(input),
  }
}

/** Crée un lien (le précédent est révoqué) et renvoie le message à copier. */
export async function createLinkAction(submissionId: string): Promise<LinkMessage> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const sub = isUuid(submissionId) ? await loadSubmission(ctx.db, submissionId) : null
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  if (sub.status === 'refused') return { ok: false, message: 'Ce financeur a refusé le dossier.' }
  try {
    const link = await createShareLink(ctx.db, submissionId, ctx.admin.userId)
    await logAdminEvent(ctx.admin, { action: 'Lien de partage créé', requestId: sub.request_id, leaserId: sub.leaser_id, after: { expires_at: link.expires_at } })
    refresh(sub.request_id)
    return await buildMessage(ctx.db, link.id, ctx.admin.name)
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Lien non créé.' }
  }
}

/** Lien actif et message, pour le recopier. */
export async function linkMessageAction(submissionId: string): Promise<LinkMessage> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const sub = isUuid(submissionId) ? await loadSubmission(ctx.db, submissionId) : null
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  const link = await latestLink(ctx.db, submissionId)
  if (!linkActive(link)) return { ok: false, message: 'Aucun lien actif : créez-en un.' }
  return buildMessage(ctx.db, link!.id, ctx.admin.name)
}

/** L'équipe a envoyé le lien (ou saisi le dossier dans le portail) : les rappels partent de maintenant. */
export async function markSentAction(submissionId: string, externalRef = ''): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const sub = isUuid(submissionId) ? await loadSubmission(ctx.db, submissionId) : null
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  if (sub.channel === 'link' && !linkActive(await latestLink(ctx.db, submissionId))) return { ok: false, message: 'Créez d’abord le lien.' }
  const ref = externalRef.trim().slice(0, 120) || null
  await touch(ctx.db, submissionId, { status: 'sent', sent_at: new Date().toISOString(), sent_by: ctx.admin.userId, ...(ref ? { external_ref: ref } : {}) })
  await logAdminEvent(ctx.admin, { action: sub.channel === 'portal' ? 'Dossier saisi dans le portail du financeur' : 'Lien de partage envoyé au financeur', requestId: sub.request_id, leaserId: sub.leaser_id, note: ref })
  refresh(sub.request_id)
  return { ok: true, message: 'Noté : les rappels partent de maintenant.' }
}

export async function recordResponseAction(submissionId: string, response: string, note: string): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  if (!isResponse(response)) return { ok: false, message: 'Réponse inconnue.' }
  const sub = isUuid(submissionId) ? await loadSubmission(ctx.db, submissionId) : null
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  const text = note.trim().slice(0, 1000)
  if (response !== 'accepted' && !text) return { ok: false, message: response === 'refused' ? 'Indiquez le motif du refus.' : 'Indiquez la pièce demandée.' }
  const now = new Date().toISOString()
  await touch(ctx.db, submissionId, { status: response, responded_at: now, response_note: text || null, ...(sub.sent_at ? {} : { sent_at: now }) })
  // Un refus ferme le lien : le financeur n'a plus besoin du dossier
  if (response === 'refused') await ctx.db.from('share_links').update({ revoked_at: now }).eq('submission_id', submissionId).is('revoked_at', null)
  await logAdminEvent(ctx.admin, { action: `Réponse du financeur : ${RESPONSE_LABEL[response].toLowerCase()}`, requestId: sub.request_id, leaserId: sub.leaser_id, before: { status: sub.status }, after: { status: response }, note: text || null })
  refresh(sub.request_id)
  return {
    ok: true,
    message: response === 'accepted' ? 'Accord noté. Saisissez l’offre dans « Offres » pour que le client la voie.'
      : response === 'more_info' ? 'Noté. Demandez la pièce au client depuis le dossier.' : 'Refus noté, lien fermé.',
  }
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
  const sub = isUuid(input.submissionId) ? await loadSubmission(ctx.db, input.submissionId) : null
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  if (input.mimeType !== 'application/pdf') return { ok: false, message: 'La note doit être un PDF.' }
  if (!(input.size > 0 && input.size <= MAX_DOCUMENT_BYTES)) return { ok: false, message: 'Fichier trop volumineux (20 Mo max).' }
  const safe = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
  const path = `${creditNoteFolder(sub.request_id)}${sub.id}-${Date.now()}-${safe}`
  const { data, error } = await ctx.db.storage.from('documents').createSignedUploadUrl(path)
  if (error || !data) return { ok: false, message: 'Envoi impossible, réessayez.' }
  return { ok: true, path, token: data.token }
}

export async function attachCreditNoteAction(input: { submissionId: string; path: string; fileName: string }): Promise<TransmissionState> {
  const ctx = await editor()
  if (ctx.error !== null) return { ok: false, message: ctx.error }
  const sub = isUuid(input.submissionId) ? await loadSubmission(ctx.db, input.submissionId) : null
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  if (!input.path.startsWith(`${creditNoteFolder(sub.request_id)}${sub.id}-`) || input.path.includes('..')) return { ok: false, message: 'Fichier invalide.' }
  await touch(ctx.db, sub.id, { credit_note_path: input.path, credit_note_name: input.fileName.slice(0, 200) })
  await logAdminEvent(ctx.admin, { action: 'Note de crédit jointe au lien', requestId: sub.request_id, leaserId: sub.leaser_id })
  refresh(sub.request_id)
  return { ok: true, message: 'Note jointe : elle apparaît sur le lien.' }
}
