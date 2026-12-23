import 'server-only'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logAdminEvent } from '@/lib/admin'
import { isUuid } from '@/lib/admin-request-detail'
import { isSiren } from '@/lib/company-registry'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES } from '@/lib/documents'
import { DossierInputError, parseAssistedInput } from '@/lib/dossier'
import { createAssistedDossier, inviteAssistedClient, loadAssistedRequest } from '@/lib/dossier-store'
import { STAGE_LABEL, stageKey } from '@/lib/hubspot-deals'
import { ensureAssistedDeal, findCompanyOpenDeal, syncDealStage, type OpenDeal } from '@/lib/hubspot-sync'
import { checkFile, type UploadUrl } from '@/lib/pieces-ops'
import { quotePrefill, type QuotePrefill } from '@/lib/quote-prefill'
import { RS } from '@/lib/status'
import type { OpResult, OpsCtx } from '@/lib/transmission-ops'

// Création d'un dossier par l'équipe (lot 4, docs/dossier-assiste.md) : lire le devis reçu, voir ce qui existe déjà
// pour la société, créer le dossier, inviter le client. Partagé par l'admin (dossier-actions) et le serveur MCP.
// L'appelant a vérifié le droit `decide_requests`.

const importFolder = (adminId: string) => `imports/${adminId}/`

/** Chemin d'un devis en attente de lecture, dans le dossier propre à cet équipier. */
export const isImportPath = (ctx: OpsCtx, path: unknown): path is string =>
  typeof path === 'string' && path.startsWith(importFolder(ctx.admin.userId)) && !path.includes('..')

/** Lien d'envoi signé pour le devis à lire, dans un dossier propre à l'équipier. */
export async function quoteUploadUrl(ctx: OpsCtx, input: { fileName: string; mimeType: string; size: number }): Promise<UploadUrl> {
  const invalid = checkFile(input)
  if (invalid) return { ok: false, message: invalid }
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
  const path = `${importFolder(ctx.admin.userId)}${Date.now()}-${safeName}`
  const { data, error } = await ctx.db.storage.from('documents').createSignedUploadUrl(path)
  if (error || !data) return { ok: false, message: 'Envoi impossible, réessayez.' }
  return { ok: true, path, token: data.token, signedUrl: data.signedUrl }
}

export async function removeImports(ctx: OpsCtx, paths: string[]): Promise<void> {
  const own = paths.filter(p => isImportPath(ctx, p))
  if (own.length) await ctx.db.storage.from('documents').remove(own).catch(() => {})
}

export type QuoteReading = { ok: true; prefill: QuotePrefill } | { ok: false; message: string }

/** Lit le devis déposé avec Claude (un appel). Le fichier reste en place : l'appelant le retire ou le range. */
export async function readQuote(ctx: OpsCtx, path: string): Promise<QuoteReading> {
  if (!isImportPath(ctx, path)) return { ok: false, message: 'Devis introuvable.' }
  try {
    const { data: file, error } = await ctx.db.storage.from('documents').download(path)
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
  }
}

/** Ce qui existe déjà pour cette société : un dossier encore ouvert, une affaire HubSpot ouverte sans dossier. */
export type CompanyContext = {
  openDossier: { id: string; label: string } | null
  deal: (OpenDeal & { stageLabel: string | null }) | null
  hubspotUnavailable: boolean
}

export async function companyContext(db: SupabaseClient, raw: string): Promise<CompanyContext | null> {
  const siren = raw.replace(/\s+/g, '')
  if (!isSiren(siren)) return null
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

export type CreateResult = { ok: true; requestId: string; companyId: string; devisPieceId: string | null } | { ok: false; message: string }

/** Crée le dossier (sans email), depuis les champs du formulaire « Nouveau dossier ». Le devis et l'invitation suivent. */
export async function createDossier(ctx: OpsCtx, form: FormData): Promise<CreateResult> {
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

/** Envoie (ou renvoie) l'invitation : nouveau lien, email « Votre dossier est prêt ». */
export async function inviteClient(ctx: OpsCtx, requestId: string): Promise<OpResult> {
  if (!isUuid(requestId)) return { ok: false, message: 'Dossier introuvable.' }
  try {
    const request = await loadAssistedRequest(ctx.db, requestId)
    if (!request || request.status !== RS.draft) return { ok: false, message: 'Ce dossier n’est plus en préparation.' }
    if (!request.invited_email) return { ok: false, message: 'Aucun email de contact sur ce dossier.' }
    const { sent } = await inviteAssistedClient(ctx.db, request)
    await logAdminEvent(ctx.admin, { requestId, action: request.invited_at ? 'Invitation renvoyée' : 'Invitation envoyée', after: { email: request.invited_email } })
    revalidatePath(`/admin/dossiers/${requestId}`)
    return sent ? { ok: true, message: `Invitation envoyée à ${request.invited_email}.` } : { ok: false, message: 'Lien créé, mais l’email n’est pas parti : réessayez.' }
  } catch (err) {
    console.error('[dossier] invitation', err)
    return { ok: false, message: 'Envoi impossible, réessayez.' }
  }
}
