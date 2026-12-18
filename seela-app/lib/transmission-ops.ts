import 'server-only'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logAdminEvent, type Admin } from '@/lib/admin'
import { isUuid } from '@/lib/admin-request-detail'
import { syncDealStage } from '@/lib/hubspot-sync'
import { createAdminClient } from '@/lib/supabase/admin'
import { MAX_DOCUMENT_BYTES } from '@/lib/documents'
import {
  createShareLink, creditNoteFolder, ensureSubmission, latestLink, loadShareContext, loadSubmission, shareUrl,
} from '@/lib/transmission-store'
import { RESPONSE_LABEL, isResponse, leaserMessage, leaserSubject, linkActive } from '@/lib/transmission'

// Opérations du lot 5 « Transmission », partagées par les boutons de l'admin (app/admin/transmission-actions.ts)
// et le serveur MCP (app/api/mcp) : mêmes règles, même journal, même synchro HubSpot. Aucun email ne part d'ici.
// L'appelant a vérifié le droit `decide_requests`.

export type OpsCtx = { db: SupabaseClient; admin: Admin }
export type OpResult = { ok: boolean; message: string }
export type LinkMessage =
  | { ok: true; url: string; subject: string; message: string; expiresAt: string; contact: string | null; leaser: string }
  | { ok: false; message: string }

/** Rafraîchit la fiche et fait avancer l'affaire HubSpot (envoyé, accord, refus) après la réponse. */
export function refreshRequest(requestId: string) {
  revalidatePath(`/admin/dossiers/${requestId}`)
  revalidatePath('/admin/a-suivre')
  after(() => syncDealStage(createAdminClient(), requestId))
}

async function touch(db: SupabaseClient, submissionId: string, values: Record<string, unknown>) {
  const { error } = await db.from('request_submissions').update({ ...values, updated_at: new Date().toISOString() }).eq('id', submissionId)
  if (error) throw new Error(error.message)
}

const subOf = (ctx: OpsCtx, submissionId: string) => (isUuid(submissionId) ? loadSubmission(ctx.db, submissionId) : Promise.resolve(null))

/** Ajoute un financeur au dossier (sans doublon). Renvoie l'id de l'envoi. */
export async function addSubmission(ctx: OpsCtx, requestId: string, leaserId: string): Promise<OpResult & { submissionId?: string }> {
  if (!isUuid(requestId) || !isUuid(leaserId)) return { ok: false, message: 'Financeur introuvable.' }
  const { data: request } = await ctx.db.from('financing_requests').select('status, assisted_at').eq('id', requestId).maybeSingle()
  const r = request as { status: string; assisted_at: string | null } | null
  // Brouillon d'un client : rien à transmettre. Dossier préparé par l'équipe : transmissible avant d'être complet
  if (!r || (r.status === 'draft' && !r.assisted_at)) return { ok: false, message: 'Le dossier n’est pas encore complet.' }
  try {
    const submissionId = await ensureSubmission(ctx.db, requestId, leaserId, ctx.admin.userId)
    await logAdminEvent(ctx.admin, { action: 'Financeur ajouté au dossier', requestId, leaserId })
    refreshRequest(requestId)
    return { ok: true, message: 'Financeur ajouté.', submissionId }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Ajout impossible.' }
  }
}

export async function buildLinkMessage(db: SupabaseClient, linkId: string, senderName: string): Promise<LinkMessage> {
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
    supplierName: share.suppliers.length > 1 ? share.suppliers.join(', ') : share.request.supplier_name,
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
export async function createLink(ctx: OpsCtx, submissionId: string): Promise<LinkMessage> {
  const sub = await subOf(ctx, submissionId)
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  if (sub.status === 'refused') return { ok: false, message: 'Ce financeur a refusé le dossier.' }
  try {
    const link = await createShareLink(ctx.db, submissionId, ctx.admin.userId)
    await logAdminEvent(ctx.admin, { action: 'Lien de partage créé', requestId: sub.request_id, leaserId: sub.leaser_id, after: { expires_at: link.expires_at } })
    refreshRequest(sub.request_id)
    return await buildLinkMessage(ctx.db, link.id, ctx.admin.name)
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Lien non créé.' }
  }
}

/** Lien actif et message, pour le recopier. */
export async function linkMessage(ctx: OpsCtx, submissionId: string): Promise<LinkMessage> {
  const sub = await subOf(ctx, submissionId)
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  const link = await latestLink(ctx.db, submissionId)
  if (!linkActive(link)) return { ok: false, message: 'Aucun lien actif : créez-en un.' }
  return buildLinkMessage(ctx.db, link!.id, ctx.admin.name)
}

/** L'équipe a envoyé le lien (ou saisi le dossier dans le portail) : les rappels partent de maintenant. */
export async function markSent(ctx: OpsCtx, submissionId: string, externalRef = ''): Promise<OpResult> {
  const sub = await subOf(ctx, submissionId)
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  if (sub.channel === 'link' && !linkActive(await latestLink(ctx.db, submissionId))) return { ok: false, message: 'Créez d’abord le lien.' }
  const ref = externalRef.trim().slice(0, 120) || null
  await touch(ctx.db, submissionId, { status: 'sent', sent_at: new Date().toISOString(), sent_by: ctx.admin.userId, ...(ref ? { external_ref: ref } : {}) })
  await logAdminEvent(ctx.admin, { action: sub.channel === 'portal' ? 'Dossier saisi dans le portail du financeur' : 'Lien de partage envoyé au financeur', requestId: sub.request_id, leaserId: sub.leaser_id, note: ref })
  refreshRequest(sub.request_id)
  return { ok: true, message: 'Noté : les rappels partent de maintenant.' }
}

export async function recordResponse(ctx: OpsCtx, submissionId: string, response: string, note: string): Promise<OpResult> {
  if (!isResponse(response)) return { ok: false, message: 'Réponse inconnue.' }
  const sub = await subOf(ctx, submissionId)
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  const text = note.trim().slice(0, 1000)
  if (response !== 'accepted' && !text) return { ok: false, message: response === 'refused' ? 'Indiquez le motif du refus.' : 'Indiquez la pièce demandée.' }
  const now = new Date().toISOString()
  await touch(ctx.db, submissionId, { status: response, responded_at: now, response_note: text || null, ...(sub.sent_at ? {} : { sent_at: now }) })
  // Un refus ferme le lien : le financeur n'a plus besoin du dossier
  if (response === 'refused') await ctx.db.from('share_links').update({ revoked_at: now }).eq('submission_id', submissionId).is('revoked_at', null)
  await logAdminEvent(ctx.admin, { action: `Réponse du financeur : ${RESPONSE_LABEL[response].toLowerCase()}`, requestId: sub.request_id, leaserId: sub.leaser_id, before: { status: sub.status }, after: { status: response }, note: text || null })
  refreshRequest(sub.request_id)
  return {
    ok: true,
    message: response === 'accepted' ? 'Accord noté. Saisissez l’offre dans « Offres » pour que le client la voie.'
      : response === 'more_info' ? 'Noté. Demandez la pièce au client depuis le dossier.' : 'Refus noté, lien fermé.',
  }
}

const safeName = (fileName: string) => fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)

/** Adresse de dépôt signée pour une note de crédit (PDF, 20 Mo max), à joindre ensuite avec attachCreditNote. */
export async function creditNoteUploadUrl(ctx: OpsCtx, input: { submissionId: string; fileName: string; mimeType: string; size: number }):
  Promise<{ ok: true; path: string; token: string; signedUrl: string } | { ok: false; message: string }> {
  const sub = await subOf(ctx, input.submissionId)
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  if (input.mimeType !== 'application/pdf') return { ok: false, message: 'La note doit être un PDF.' }
  if (!(input.size > 0 && input.size <= MAX_DOCUMENT_BYTES)) return { ok: false, message: 'Fichier trop volumineux (20 Mo max).' }
  const path = `${creditNoteFolder(sub.request_id)}${sub.id}-${Date.now()}-${safeName(input.fileName)}`
  const { data, error } = await ctx.db.storage.from('documents').createSignedUploadUrl(path)
  if (error || !data) return { ok: false, message: 'Envoi impossible, réessayez.' }
  return { ok: true, path, token: data.token, signedUrl: data.signedUrl }
}

export async function attachCreditNote(ctx: OpsCtx, input: { submissionId: string; path: string; fileName: string }): Promise<OpResult> {
  const sub = await subOf(ctx, input.submissionId)
  if (!sub) return { ok: false, message: 'Envoi introuvable.' }
  if (!input.path.startsWith(`${creditNoteFolder(sub.request_id)}${sub.id}-`) || input.path.includes('..')) return { ok: false, message: 'Fichier invalide.' }
  await touch(ctx.db, sub.id, { credit_note_path: input.path, credit_note_name: input.fileName.slice(0, 200) })
  await logAdminEvent(ctx.admin, { action: 'Note de crédit jointe au lien', requestId: sub.request_id, leaserId: sub.leaser_id })
  refreshRequest(sub.request_id)
  return { ok: true, message: 'Note jointe : elle apparaît sur le lien.' }
}

/** Reprend la note de crédit d'un autre envoi du même dossier (copie du fichier : chaque envoi garde la sienne). */
export async function copyCreditNote(ctx: OpsCtx, fromSubmissionId: string, toSubmissionId: string): Promise<OpResult> {
  const [from, to] = await Promise.all([subOf(ctx, fromSubmissionId), subOf(ctx, toSubmissionId)])
  if (!from || !to || from.request_id !== to.request_id) return { ok: false, message: 'Envois introuvables ou de dossiers différents.' }
  if (!from.credit_note_path || !from.credit_note_name) return { ok: false, message: 'Pas de note de crédit sur l’envoi source.' }
  const path = `${creditNoteFolder(to.request_id)}${to.id}-${Date.now()}-${safeName(from.credit_note_name)}`
  const { error } = await ctx.db.storage.from('documents').copy(from.credit_note_path, path)
  if (error) return { ok: false, message: `Copie impossible : ${error.message}` }
  return attachCreditNote(ctx, { submissionId: to.id, path, fileName: from.credit_note_name })
}
