'use server'

import { revalidatePath } from 'next/cache'
import { logAdminEvent, requireAdmin } from '@/lib/admin'
import { can } from '@/lib/admin-roles'
import { isUuid } from '@/lib/admin-request-detail'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { isPieceKind, PIECE_INFO, pieceFolder, teamProfilePiece } from '@/lib/pieces'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES, MAX_IMAGE_BYTES } from '@/lib/documents'
import { readAndStorePiece } from '@/lib/piece-reader'
import { dispensePiece, reviewPiece } from '@/lib/pieces-store'
import { emailClientPieceRefused, sendEmail } from '@/lib/email'
import { ActivityError, parseActivity, parseCriteria } from '@/lib/profile'
import { completeCompanyDossiers } from '@/lib/dossier-store'

export type PieceReviewState = { ok: boolean; message: string } | null

const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim().slice(0, 1000)

function refresh(companyId: string) {
  revalidatePath(`/admin/crm/societes/${companyId}`)
  revalidatePath('/admin/dossiers', 'layout')
}

/** Valider ou refuser une pièce déposée. Un refus exige un motif, envoyé au client. */
export async function reviewPieceAction(_: PieceReviewState, form: FormData): Promise<PieceReviewState> {
  const admin = await requireAdmin()
  if (!can(admin.role, 'decide_requests')) return { ok: false, message: 'Votre rôle ne permet pas cette action.' }
  if (!isServiceRoleConfigured()) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
  const id = field(form, 'pieceId'), companyId = field(form, 'companyId'), decision = field(form, 'decision'), note = field(form, 'note')
  // Pièce d'un dossier assisté : le client la remplace depuis son dossier
  const requestId = field(form, 'requestId')
  if (!isUuid(id) || !isUuid(companyId)) return { ok: false, message: 'Pièce introuvable.' }
  if (decision !== 'validee' && decision !== 'refusee') return { ok: false, message: 'Décision inconnue.' }
  if (decision === 'refusee' && note.length < 3) return { ok: false, message: 'Indiquez au client pourquoi la pièce est refusée.' }
  try {
    const db = createAdminClient()
    const doc = await reviewPiece(db, id, decision, admin.userId, decision === 'refusee' ? note : note || null)
    if (!doc) return { ok: false, message: 'Pièce introuvable ou déjà effacée.' }
    // Une liasse se nomme avec son exercice (« Liasse fiscale 2025 »), dans le message et l'email au client
    const base = isPieceKind(doc.kind) ? PIECE_INFO[doc.kind].label : doc.kind
    const asked = doc.request_piece_id ? (await db.from('request_pieces').select('label').eq('id', doc.request_piece_id).maybeSingle()).data as { label: string | null } | null : null
    const label = asked?.label ?? (doc.kind === 'liasse' && doc.period_end ? `${base} ${doc.period_end.slice(0, 4)}` : base)
    await logAdminEvent(admin, { action: decision === 'validee' ? 'Pièce validée' : 'Pièce refusée', after: { company_id: companyId, piece: doc.kind }, note: note || null })
    if (decision === 'refusee') {
      const { data: company } = await db.from('companies').select('name, contacts ( email, user_id )').eq('id', companyId).maybeSingle()
      const c = company as unknown as { name: string; contacts: { email: string | null; user_id: string | null }[] | null } | null
      const email = c?.contacts?.find(x => x.user_id && x.email)?.email
      const href = isUuid(requestId) ? `${(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.everlease.fr').replace(/\/+$/, '')}/app/offres/${requestId}` : undefined
      if (email) await sendEmail({ ...emailClientPieceRefused({ userEmail: email, companyName: c?.name ?? 'Votre société', pieceLabel: label, note, href }), companyId, ...(href ? { template: 'piece_a_remplacer', requestId } : {}) }).catch(() => null)
    }
    // Une pièce validée peut compléter un dossier assisté en préparation (lot 4)
    if (decision === 'validee') await completeCompanyDossiers(db, companyId)
    refresh(companyId)
    return { ok: true, message: decision === 'validee' ? `${label} validée.` : `${label} refusée, le client est prévenu.` }
  } catch (err) {
    console.error('[pièces]', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
}

/** Dispenser une pièce requise (motif interne obligatoire) : elle ne bloque plus la transmission. */
export async function dispensePieceAction(_: PieceReviewState, form: FormData): Promise<PieceReviewState> {
  const admin = await requireAdmin()
  if (!can(admin.role, 'decide_requests')) return { ok: false, message: 'Votre rôle ne permet pas cette action.' }
  if (!isServiceRoleConfigured()) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
  const companyId = field(form, 'companyId'), kind = field(form, 'kind'), note = field(form, 'note')
  const year = /^\d{4}$/.test(field(form, 'year')) ? Number(field(form, 'year')) : null
  if (!isUuid(companyId) || !isPieceKind(kind)) return { ok: false, message: 'Pièce inconnue.' }
  if (note.length < 3) return { ok: false, message: 'Indiquez pourquoi cette pièce n’est pas requise.' }
  try {
    const db = createAdminClient()
    await dispensePiece(db, companyId, kind, admin.userId, note, year)
    await logAdminEvent(admin, { action: 'Pièce dispensée', after: { company_id: companyId, piece: kind, year }, note })
    await completeCompanyDossiers(db, companyId)
    refresh(companyId)
    return { ok: true, message: `${PIECE_INFO[kind].label}${year ? ` ${year}` : ''} : dispense enregistrée.` }
  } catch (err) {
    console.error('[pièces]', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
}

type UploadInput = { companyId: string; kind: string; year?: number | null; fileName: string; mimeType: string; size: number }

function checkFile(input: Pick<UploadInput, 'mimeType' | 'size'>): string | null {
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(input.mimeType)) return 'Format non supporté (PDF, JPG ou PNG).'
  if (!(input.size > 0 && input.size <= MAX_DOCUMENT_BYTES)) return 'Fichier trop volumineux (20 Mo max).'
  if (input.mimeType !== 'application/pdf' && input.size > MAX_IMAGE_BYTES) return 'Image trop volumineuse (5 Mo max) : envoyez un PDF.'
  return null
}

/**
 * Lien d'envoi signé (5 min) pour déposer une pièce du profil (liasse, prévisionnel, situation, Kbis…) que le client
 * nous a déjà envoyée, dans le dossier de sa société.
 */
export async function teamProfileUploadUrlAction(input: UploadInput): Promise<{ ok: true; path: string; token: string } | { ok: false; message: string }> {
  const admin = await requireAdmin()
  if (!can(admin.role, 'decide_requests')) return { ok: false, message: 'Votre rôle ne permet pas cette action.' }
  if (!isServiceRoleConfigured()) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
  const target = teamProfilePiece(input.kind, input.year)
  if (!isUuid(input.companyId) || !target) return { ok: false, message: 'Pièce inconnue.' }
  const invalid = checkFile(input)
  if (invalid) return { ok: false, message: invalid }
  const safeName = String(input.fileName ?? '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
  const path = `${pieceFolder(input.companyId)}${target.kind}-${Date.now()}-${safeName}`
  const { data, error } = await createAdminClient().storage.from('documents').createSignedUploadUrl(path)
  if (error || !data) return { ok: false, message: 'Envoi impossible, réessayez.' }
  return { ok: true, path, token: data.token }
}

/**
 * Pièce du profil déposée par l'équipe : rangée dans le profil de la société (elle sert à tous ses dossiers),
 * validée d'office comme le devis déposé par l'équipe, puis lue par Claude pour la relecture.
 */
export async function attachTeamProfilePieceAction(input: UploadInput & { path: string; requestId?: string | null }): Promise<PieceReviewState> {
  const admin = await requireAdmin()
  if (!can(admin.role, 'decide_requests')) return { ok: false, message: 'Votre rôle ne permet pas cette action.' }
  if (!isServiceRoleConfigured()) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
  const target = teamProfilePiece(input.kind, input.year)
  if (!isUuid(input.companyId) || !target) return { ok: false, message: 'Pièce inconnue.' }
  if (typeof input.path !== 'string' || !input.path.startsWith(pieceFolder(input.companyId)) || input.path.includes('..')) return { ok: false, message: 'Fichier invalide.' }
  const invalid = checkFile(input)
  if (invalid) return { ok: false, message: invalid }
  const requestId = input.requestId && isUuid(input.requestId) ? input.requestId : null
  try {
    const db = createAdminClient()
    const now = new Date().toISOString()
    const { data, error } = await db.from('company_documents').insert({
      company_id: input.companyId, kind: target.kind, status: 'validee', period_end: target.periodEnd,
      path: input.path, file_name: String(input.fileName ?? '').slice(0, 200) || null, mime_type: input.mimeType, size_bytes: Math.round(input.size),
      uploaded_by: admin.userId, reviewed_by: admin.userId, reviewed_at: now,
    }).select('id').single()
    if (error || !data) throw new Error(error?.message ?? 'insertion')
    const label = `${PIECE_INFO[target.kind].label}${target.year ? ` ${target.year}` : ''}`
    await logAdminEvent(admin, { requestId, action: 'Pièce déposée par l’équipe', after: { company_id: input.companyId, piece: target.kind, year: target.year } })
    // Lecture de Claude (bonne pièce, bonne société, bonne période) : elle n'empêche jamais le dépôt
    const { data: co } = await db.from('companies').select('name, siren').eq('id', input.companyId).maybeSingle()
    const company = co as { name: string | null; siren: string | null } | null
    await readAndStorePiece(db, { id: (data as { id: string }).id, path: input.path, mimeType: input.mimeType }, {
      kind: target.kind, year: target.year, companyName: company?.name ?? null, siren: company?.siren ?? null, today: now.slice(0, 10),
    })
    // Une liasse déposée : le score et l'analyse crédit savent que les comptes sont là
    if (target.kind === 'liasse') await db.from('companies').update({ financial_docs_uploaded: true }).eq('id', input.companyId)
    await completeCompanyDossiers(db, input.companyId)
    refresh(input.companyId)
    return { ok: true, message: `${label} : déposée et validée.` }
  } catch (err) {
    console.error('[pièces] dépôt équipe', err)
    return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  }
}

/** Publier l'analyse du profil : étape 3 pour le client, et 4 si des types de financeur sont cochés. */
export async function publishProfileAction(_: PieceReviewState, form: FormData): Promise<PieceReviewState> {
  const admin = await requireAdmin()
  if (!can(admin.role, 'decide_requests')) return { ok: false, message: 'Votre rôle ne permet pas cette action.' }
  if (!isServiceRoleConfigured()) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
  const companyId = field(form, 'companyId')
  if (!isUuid(companyId)) return { ok: false, message: 'Société introuvable.' }
  const withdraw = field(form, 'withdraw') === '1'
  const criteria = withdraw ? [] : parseCriteria(form)
  try {
    const { error } = await createAdminClient().from('companies').update(withdraw
      ? { profile_reviewed_at: null, profile_reviewed_by: null, profile_criteria: null }
      : { profile_reviewed_at: new Date().toISOString(), profile_reviewed_by: admin.userId, profile_criteria: criteria }).eq('id', companyId)
    if (error) throw new Error(error.message)
    await logAdminEvent(admin, { action: withdraw ? 'Analyse du profil retirée' : 'Analyse du profil publiée', after: { company_id: companyId, criteria } })
    refresh(companyId)
    return { ok: true, message: withdraw ? 'Analyse retirée du profil du client.' : criteria.length ? 'Publié : le client voit les types de financeur cochés.' : 'Publié : le client voit que son profil est analysé.' }
  } catch (err) {
    console.error('[profil]', err)
    return { ok: false, message: 'Publication impossible : la migration du lot 3 est-elle appliquée ?' }
  }
}

/** Activité de la société, renseignée après l'appel. */
export async function saveActivityAdminAction(_: PieceReviewState, form: FormData): Promise<PieceReviewState> {
  const admin = await requireAdmin()
  if (!can(admin.role, 'add_notes')) return { ok: false, message: 'Votre rôle ne permet pas cette action.' }
  if (!isServiceRoleConfigured()) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
  const companyId = field(form, 'companyId')
  if (!isUuid(companyId)) return { ok: false, message: 'Société introuvable.' }
  try {
    const activity = parseActivity(form)
    const { error } = await createAdminClient().from('companies').update(activity).eq('id', companyId)
    if (error) throw new Error(error.message)
    await logAdminEvent(admin, { action: 'Activité de la société modifiée', after: { company_id: companyId, ...activity } })
    refresh(companyId)
    return { ok: true, message: 'Activité enregistrée.' }
  } catch (err) {
    if (err instanceof ActivityError) return { ok: false, message: err.message }
    console.error('[profil]', err)
    return { ok: false, message: 'Enregistrement impossible : la migration du lot 3 est-elle appliquée ?' }
  }
}
