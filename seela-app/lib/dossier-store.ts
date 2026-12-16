import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  autoSituations, DossierInputError, dossierChecklist, dossierProgress, dossierToDo, initialPieces, minutesFor,
  type AssistedInput, type DossierChecklist, type RequestPiece, type Situation,
} from '@/lib/dossier'
import { loadCompanyPieces } from '@/lib/pieces-store'
import { supabasePartnerStore } from '@/lib/partner-store'
import { hashToken, INVITATION_DAYS, newToken } from '@/lib/partner-workflow'
import { emailClientAssistedInvitation, emailClientDossierComplete, sendEmail } from '@/lib/email'
import { RS } from '@/lib/status'
import type { PieceKind } from '@/lib/pieces'

// Lot 4 « Dossier assisté » : lecture et écriture en base (service role), règles dans lib/dossier.ts.

export const ASSISTED_COLUMNS =
  'id, user_id, company_id, status, assisted_at, assisted_by, asset_label, situations, hubspot_deal_url, invited_name, invited_email, invited_at, reminder_count, last_reminder_at, completed_at, reminders_paused_at, owner_id, client_joined_at, total_amount, duration_months, document_type, created_at, consent_at, partner_company_id'

export type AssistedRequest = {
  id: string
  user_id: string | null
  company_id: string | null
  status: string
  assisted_at: string | null
  assisted_by: string | null
  asset_label: string | null
  situations: Situation[] | null
  hubspot_deal_url: string | null
  invited_name: string | null
  invited_email: string | null
  invited_at: string | null
  reminder_count: number
  last_reminder_at: string | null
  completed_at: string | null
  reminders_paused_at: string | null
  owner_id: string | null
  client_joined_at: string | null
  total_amount: number | string | null
  duration_months: number | null
  document_type: string | null
  created_at: string
  /** Accord du client à la transmission (lot 5) : sans lui, le dossier complet reste en préparation. */
  consent_at: string | null
  /** Dossier apporté par un distributeur : son nom figure dans l'invitation du client. */
  partner_company_id?: string | null
}

export async function loadAssistedRequest(db: SupabaseClient, requestId: string): Promise<AssistedRequest | null> {
  const { data, error } = await db.from('financing_requests').select(ASSISTED_COLUMNS).eq('id', requestId).maybeSingle()
  // Avant la migration, les colonnes n'existent pas : le dossier n'est pas assisté
  if (error) return null
  const row = data as AssistedRequest | null
  return row?.assisted_at ? row : null
}

export async function loadRequestPieces(db: SupabaseClient, requestId: string): Promise<RequestPiece[]> {
  const { data, error } = await db.from('request_pieces')
    .select('id, kind, label, reason, source, removed_at, created_at').eq('request_id', requestId).order('created_at')
  if (error) return []
  return (data ?? []) as RequestPiece[]
}

/** Tout ce qu'il faut pour afficher un dossier assisté : la société, ses pièces, la liste du dossier. */
export async function loadDossierState(db: SupabaseClient, request: AssistedRequest): Promise<{
  companyName: string | null; creationYear: number | null; checklist: DossierChecklist; progress: ReturnType<typeof dossierProgress>
}> {
  const [{ data: co }, docs, pieces] = await Promise.all([
    request.company_id ? db.from('companies').select('name, creation_year').eq('id', request.company_id).maybeSingle() : Promise.resolve({ data: null }),
    request.company_id ? loadCompanyPieces(db, request.company_id) : Promise.resolve([]),
    loadRequestPieces(db, request.id),
  ])
  const company = co as { name: string | null; creation_year: number | null } | null
  const checklist = dossierChecklist({ creation_year: company?.creation_year ?? null }, docs, pieces)
  return { companyName: company?.name ?? null, creationYear: company?.creation_year ?? null, checklist, progress: dossierProgress(checklist) }
}

/**
 * Crée le dossier après l'appel : la société par SIREN (depuis le registre si elle est inconnue), le dossier en
 * préparation sans compte client, une ligne pour le besoin, et les pièces demandées. Aucun email ici.
 */
export async function createAssistedDossier(db: SupabaseClient, adminId: string, input: AssistedInput, now = new Date()): Promise<{ requestId: string; companyId: string; companyName: string }> {
  const company = await supabasePartnerStore(db).findOrCreateClientCompany(input.siren)
  const { data: co } = await db.from('companies').select('creation_year').eq('id', company.id).maybeSingle()
  const creationYear = (co as { creation_year?: number | null } | null)?.creation_year ?? null
  const situations = [...new Set<Situation>([...autoSituations({ amount: input.amount, creationYear }, now), ...input.situations])]

  const { data: request, error } = await db.from('financing_requests').insert({
    user_id: null,
    company_id: company.id,
    status: RS.draft,
    // Le matching en déduit leasing (devis) ou lease-back (facture)
    document_type: input.leaseBack ? 'facture' : 'devis',
    total_amount: input.amount,
    duration_months: input.durationMonths,
    periodicite: 'mensuelle',
    asset_label: input.assetLabel,
    situations,
    hubspot_deal_url: input.hubspotDealUrl,
    hubspot_deal_id: input.hubspotDealId,
    invited_name: input.contactName,
    invited_email: input.email,
    owner_id: input.ownerId ?? adminId,
    assisted_at: now.toISOString(),
    assisted_by: adminId,
    // Fournisseur et références du devis lu par Claude
    ...(input.quote?.meta ?? {}),
  }).select('id').single()
  if (error?.code === '23505' && input.hubspotDealId) throw new DossierInputError('Cette affaire HubSpot a déjà un dossier : ouvrez-le depuis la liste des dossiers.')
  if (error || !request) throw new Error(`Dossier : création impossible (${error?.message})`)
  const requestId = request.id as string

  // Devis lu : ses lignes, cochées ou non ; sinon une ligne qui porte le besoin saisi
  const lines: Record<string, unknown>[] = input.quote
    ? input.quote.lines.map(l => ({ ...l, request_id: requestId }))
    : [{ request_id: requestId, description: input.assetLabel, quantity: 1, unit_price: input.amount, total_price: input.amount, selected: true }]
  const { error: lineErr } = await db.from('line_items').insert(lines)
  if (lineErr) throw new Error(`Dossier : ligne du besoin impossible (${lineErr.message})`)

  const pieces = initialPieces({ situations, extras: input.extras })
  const { error: piecesErr } = await db.from('request_pieces').insert(pieces.map(p => ({ ...p, request_id: requestId, created_by: adminId })))
  if (piecesErr) throw new Error(`Dossier : pièces demandées impossibles (${piecesErr.message})`)
  return { requestId, companyId: company.id, companyName: company.name }
}

export async function addRequestPiece(db: SupabaseClient, requestId: string, adminId: string, piece: { kind: PieceKind; label: string | null; reason: string | null }): Promise<void> {
  const { error } = await db.from('request_pieces').insert({ ...piece, request_id: requestId, source: 'equipe', created_by: adminId })
  if (error) throw new Error(`Pièce demandée : écriture impossible (${error.message})`)
}

export async function removeRequestPiece(db: SupabaseClient, requestId: string, pieceId: string): Promise<boolean> {
  const { data } = await db.from('request_pieces').update({ removed_at: new Date().toISOString() })
    .eq('id', pieceId).eq('request_id', requestId).is('removed_at', null).select('id')
  return (data ?? []).length === 1
}

/** Pièce demandée encore active d'un dossier (contrôle d'un dépôt). */
export async function loadActiveRequestPiece(db: SupabaseClient, pieceId: string): Promise<{ id: string; kind: string; request_id: string } | null> {
  const { data } = await db.from('request_pieces').select('id, kind, request_id').eq('id', pieceId).is('removed_at', null).maybeSingle()
  return (data as { id: string; kind: string; request_id: string } | null) ?? null
}

const APP_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.everlease.fr').replace(/\/+$/, '')

/**
 * Invitation du client : un lien personnel (les précédents ne marchent plus), puis l'email « Votre dossier est
 * prêt ». `invited_at` démarre les relances. Renvoie false si l'email n'est pas parti.
 */
export async function inviteAssistedClient(db: SupabaseClient, request: AssistedRequest, now = new Date()): Promise<{ sent: boolean }> {
  const link = await issueInvitationLink(db, request, now)

  const { checklist } = await loadDossierState(db, request)
  const toDo = dossierToDo(checklist)
  const { data: partner } = request.partner_company_id
    ? await db.from('companies').select('name').eq('id', request.partner_company_id).maybeSingle()
    : { data: null }
  const email = emailClientAssistedInvitation({
    partnerName: (partner as { name?: string | null } | null)?.name?.trim() || null,
    to: request.invited_email!,
    firstName: firstNameOf(request.invited_name),
    assetLabel: request.asset_label ?? 'votre équipement',
    amount: request.total_amount == null ? null : Number(request.total_amount),
    missing: toDo.map(r => r.label),
    minutes: minutesFor(toDo.length),
    link,
  })
  const sent = await sendEmail({ ...email, requestId: request.id, companyId: request.company_id ?? undefined })
  await db.from('financing_requests').update({ invited_at: now.toISOString(), updated_at: now.toISOString() }).eq('id', request.id)
  return { sent: !!sent.success }
}

/**
 * Lien personnel vers le dossier. Tant que le client n'a pas ouvert son espace, un nouveau lien d'invitation
 * (les précédents ne marchent plus : seul le dernier email compte) ; ensuite, la page du dossier.
 */
export async function issueInvitationLink(db: SupabaseClient, request: AssistedRequest, now = new Date()): Promise<string> {
  if (request.client_joined_at) return `${APP_URL}/app/offres/${request.id}`
  if (!request.invited_email) throw new Error('Dossier sans email de contact')
  const token = newToken()
  await supabasePartnerStore(db).revokeInvitations(request.id)
  const { error } = await db.from('request_invitations').insert({
    request_id: request.id, email: request.invited_email, token_hash: hashToken(token), created_by: null,
    expires_at: new Date(now.getTime() + INVITATION_DAYS * 24 * 3600 * 1000).toISOString(),
  })
  if (error) throw new Error(`Invitation : écriture impossible (${error.message})`)
  return `${APP_URL}/invitation/${token}`
}

export function firstNameOf(name: string | null): string | null {
  const first = name?.trim().split(/\s+/)[0]
  return first && first.length > 1 ? first : null
}

/**
 * Dossier complet (toutes les pièces nécessaires validées ou dispensées) : il passe « transmis », les offres
 * indicatives se calculent comme pour une demande du client, et le client est prévenu. Une seule fois.
 */
export async function completeIfReady(db: SupabaseClient, requestId: string, now = new Date()): Promise<boolean> {
  const request = await loadAssistedRequest(db, requestId)
  if (!request || request.status !== RS.draft || request.completed_at || !request.consent_at) return false
  const { progress } = await loadDossierState(db, request)
  if (!progress.complete) return false

  const { data: claimed } = await db.from('financing_requests')
    .update({ status: RS.submitted, completed_at: now.toISOString(), updated_at: now.toISOString() })
    .eq('id', requestId).eq('status', RS.draft).is('completed_at', null).select('id')
  if ((claimed ?? []).length !== 1) return false

  // Offres indicatives et analyse crédit, comme une demande transmise par le client ; une panne ne bloque rien
  const [{ runMatching }, { analyzeSubmission }] = await Promise.all([import('@/lib/matching'), import('@/lib/credit-analyst')])
  await runMatching(db, requestId).catch(err => console.error('[dossier] matching', err))
  await analyzeSubmission(db, requestId).catch(err => console.error('[dossier] analyse', err))
  // Affaire HubSpot : offres montrées au client → « Offres transmises »
  await (await import('@/lib/hubspot-sync')).syncDealStage(db, requestId)

  if (request.invited_email && request.invited_at) {
    const email = emailClientDossierComplete({ to: request.invited_email, assetLabel: request.asset_label ?? 'votre équipement', link: `${APP_URL}/app/offres/${requestId}` })
    await sendEmail({ ...email, requestId, companyId: request.company_id ?? undefined }).catch(() => null)
  }
  return true
}

/** Après une décision sur une pièce de la société : chaque dossier assisté en préparation peut devenir complet. */
export async function completeCompanyDossiers(db: SupabaseClient, companyId: string): Promise<void> {
  const { data, error } = await db.from('financing_requests').select('id')
    .eq('company_id', companyId).eq('status', RS.draft).not('assisted_at', 'is', null).is('completed_at', null)
  if (error) return
  for (const r of (data ?? []) as { id: string }[]) await completeIfReady(db, r.id).catch(err => console.error('[dossier] complet', err))
}

/** Dernière action du client sur le dossier : compte ouvert depuis le lien, ou dernier dépôt de sa part. */
export async function lastClientActivity(db: SupabaseClient, request: AssistedRequest): Promise<string | null> {
  let last = request.client_joined_at
  if (request.user_id && request.company_id) {
    const { data } = await db.from('company_documents').select('created_at')
      .eq('company_id', request.company_id).eq('uploaded_by', request.user_id).order('created_at', { ascending: false }).limit(1)
    const at = (data?.[0] as { created_at?: string } | undefined)?.created_at ?? null
    if (at && (!last || at > last)) last = at
  }
  return last
}

// ─── Dossiers apportés par un distributeur (16/12/2026) ──────────────────────
// Le dossier arrive chez nous en préparation, comme un dossier assisté : rien ne part au client. L'équipe le
// vérifie sur sa fiche, demande ou dépose les pièces, puis l'invite (« Inviter le client ») quand il manque des
// éléments ou qu'une offre est prête. Les offres se calculent quand le dossier est complet (completeIfReady).

/**
 * Met un dossier distributeur en préparation chez l'équipe : client à inviter, besoin résumé, situations et
 * pièces demandées. Le partenaire perd la main sur le dossier (`user_id` vide) : il le suit depuis son espace,
 * sans pouvoir donner l'accord ni déposer à la place de son client. Aucun email ici.
 */
export async function prepareForTeam(db: SupabaseClient, requestId: string, input: {
  companyId: string; clientEmail: string; clientName: string | null; assetLabel: string; amount: number; leaseBack: boolean; hasQuote: boolean
}, now = new Date()): Promise<void> {
  const { data: co } = await db.from('companies').select('creation_year').eq('id', input.companyId).maybeSingle()
  const creationYear = (co as { creation_year?: number | null } | null)?.creation_year ?? null
  const situations = [...new Set<Situation>([...autoSituations({ amount: input.amount, creationYear }, now), ...(input.leaseBack ? ['lease_back' as const] : [])])]

  const { error } = await db.from('financing_requests').update({
    status: RS.draft,
    user_id: null,
    assisted_at: now.toISOString(),
    assisted_by: null,
    asset_label: input.assetLabel.slice(0, 200),
    situations,
    invited_email: input.clientEmail,
    invited_name: input.clientName,
    updated_at: now.toISOString(),
  }).eq('id', requestId)
  if (error) throw new Error(`Dossier distributeur : mise en préparation impossible (${error.message})`)

  // Le devis déposé par le partenaire est déjà sur le dossier : on ne le redemande pas au client
  const pieces = initialPieces({ situations, extras: [] }).filter(p => !(input.hasQuote && p.kind === 'devis'))
  if (pieces.length) {
    const { error: piecesErr } = await db.from('request_pieces').insert(pieces.map(p => ({ ...p, request_id: requestId, created_by: null })))
    if (piecesErr) throw new Error(`Dossier distributeur : pièces demandées impossibles (${piecesErr.message})`)
  }
}

/**
 * Demande rapide d'un partenaire, sans devis (SIREN et montant, comme sur les portails des loueurs) : la société
 * du client par SIREN, le dossier avec une ligne pour le besoin, puis la mise en préparation chez l'équipe.
 */
export async function createPartnerQuickRequest(db: SupabaseClient, partner: { companyId: string; contactId: string }, input: {
  siren: string; email: string; firstName: string | null; lastName: string | null; amount: number; durationMonths: number; assetLabel: string; notes: string | null
}, now = new Date()): Promise<{ requestId: string; companyId: string; companyName: string }> {
  const company = await supabasePartnerStore(db).findOrCreateClientCompany(input.siren)
  const { data: request, error } = await db.from('financing_requests').insert({
    user_id: null,
    company_id: company.id,
    status: RS.draft,
    document_type: 'devis',
    total_amount: input.amount,
    duration_months: input.durationMonths,
    periodicite: 'mensuelle',
    notes: input.notes,
    partner_company_id: partner.companyId,
    partner_contact_id: partner.contactId,
    created_by: partner.contactId,
  }).select('id').single()
  if (error || !request) throw new Error(`Demande rapide : création impossible (${error?.message})`)
  const requestId = request.id as string

  const { error: lineErr } = await db.from('line_items').insert({
    request_id: requestId, description: input.assetLabel, quantity: 1, unit_price: input.amount, total_price: input.amount, selected: true,
  })
  if (lineErr) throw new Error(`Demande rapide : ligne du besoin impossible (${lineErr.message})`)

  const clientName = [input.firstName, input.lastName].filter(Boolean).join(' ') || null
  await prepareForTeam(db, requestId, { companyId: company.id, clientEmail: input.email, clientName, assetLabel: input.assetLabel, amount: input.amount, leaseBack: false, hasQuote: false }, now)
  return { requestId, companyId: company.id, companyName: company.name }
}
