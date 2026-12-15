'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { ensureAssistedDeal, isHubspotConfigured, pushSubmissionToHubspot, syncDealStage } from '@/lib/hubspot-sync'
import { logAdminEvent, requireAdmin } from '@/lib/admin'
import { can, type Capability } from '@/lib/admin-roles'
import { presentationDeps, workflowDeps } from '@/lib/admin-store'
import { parseOfferPresentation, updateOfferPresentation } from '@/lib/offer-presentation'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { addRequestNote, recordLeaserDecision, refuseRequest, rerunMatching, validateAndTransmit, WorkflowError } from '@/lib/admin-workflow'
import { TransitionError, transitionRequest } from '@/lib/transitions'
import { parseStartDate } from '@/lib/partner-workflow'
import { RS } from '@/lib/status'
import { missingForTransmission, pieceLabels } from '@/lib/pieces'
import { loadCompanyPieces } from '@/lib/pieces-store'
import { isUuid } from '@/lib/admin-request-detail'
import { addManualOffer, parseCounterOffer, parseManualOffer, proposeCounterOffer } from '@/lib/admin-offers'
import { CreditAnalysisError, runCreditAnalysis } from '@/lib/credit-analyst'
import { opinionInfo } from '@/lib/credit-analysis'
import { OwnerChoiceError, parseOwnerChoice } from '@/lib/email-log'

export type ActionState = { ok: boolean; message: string } | null

const DENIED: ActionState = { ok: false, message: 'Votre rôle ne permet pas cette action.' }

const field = (form: FormData, name: string) => String(form.get(name) ?? '').slice(0, 2000)

// Membre de l'équipe ayant ce droit, sinon null : une Server Action reste appelable sans passer par le bouton.
async function memberWith(capability: Capability) {
  const admin = await requireAdmin()
  return can(admin.role, capability) ? admin : null
}

// Vérifie l'accès, exécute l'action, traduit les erreurs en message pour l'admin, rafraîchit la fiche.
async function run(requestId: string, action: () => Promise<void>, success: string | (() => string)): Promise<ActionState> {
  if (!isServiceRoleConfigured()) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
  try {
    await action()
  } catch (err) {
    if (err instanceof WorkflowError || err instanceof CreditAnalysisError) return { ok: false, message: err.message }
    if (err instanceof TransitionError) {
      return { ok: false, message: err.status === 409 ? 'Le dossier a changé entre-temps : rechargez la page.' : 'Écriture impossible, réessayez.' }
    }
    console.error('[admin action]', err)
    return { ok: false, message: 'Erreur inattendue, réessayez.' }
  } finally {
    if (isUuid(requestId)) {
      revalidatePath(`/admin/dossiers/${requestId}`)
      // Affaire HubSpot : offres, validation, décision du financeur, refus
      after(() => syncDealStage(createAdminClient(), requestId))
    }
  }
  return { ok: true, message: typeof success === 'function' ? success() : success }
}

export async function rerunMatchingAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('decide_requests')
  if (!admin) return DENIED
  const requestId = field(form, 'requestId')
  let offers = 0
  return run(requestId, async () => { ({ offers } = await rerunMatching(workflowDeps(admin), requestId)) }, () =>
    offers > 0
      ? `${offers} offre${offers > 1 ? 's' : ''} ajoutée${offers > 1 ? 's' : ''} : visible${offers > 1 ? 's' : ''} sur l'espace du client, aucun email envoyé.`
      : 'Aucune nouvelle offre avec la grille actuelle.')
}

export async function addNoteAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('add_notes')
  if (!admin) return DENIED
  const requestId = field(form, 'requestId')
  return run(requestId, () => addRequestNote(workflowDeps(admin), requestId, field(form, 'note')), 'Note enregistrée.')
}

export async function validateOfferAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('decide_requests')
  if (!admin) return DENIED
  const offerId = field(form, 'offerId')
  const requestId = field(form, 'requestId')
  return run(requestId, async () => {
    // Pièces requises (lib/pieces.ts) : sans elles, le dossier ne part qu'avec une dérogation motivée
    if (isUuid(requestId) && isServiceRoleConfigured()) {
      const db = createAdminClient()
      const { data: req } = await db.from('financing_requests').select('company_id, companies ( creation_year )').eq('id', requestId).maybeSingle()
      const row = req as unknown as { company_id: string | null; companies: { creation_year: number | null } | null } | null
      if (row?.company_id) {
        const missing = missingForTransmission(row.companies ?? { creation_year: null }, await loadCompanyPieces(db, row.company_id))
        if (missing.length) {
          const forceNote = field(form, 'forceNote').trim()
          if (form.get('force') !== '1' || forceNote.length < 3) {
            throw new WorkflowError(`Pièces manquantes : ${pieceLabels(missing)}. Cochez « Transmettre quand même » et indiquez un motif pour passer outre.`)
          }
          await logAdminEvent(admin, { action: 'Transmission malgré des pièces manquantes', requestId, after: { pieces: missing.map(r => r.key) }, note: forceNote })
        }
      }
    }
    await validateAndTransmit(workflowDeps(admin), offerId, field(form, 'note'))
  }, 'Offre validée. Envoyez le lien au financeur depuis « Financeurs ».')
}

export async function leaserDecisionAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('decide_requests')
  if (!admin) return DENIED
  const decision = field(form, 'decision') === 'confirmed' ? 'confirmed' : 'refused'
  return run(field(form, 'requestId'), () => recordLeaserDecision(workflowDeps(admin), field(form, 'offerId'), decision, field(form, 'reason')),
    decision === 'confirmed' ? 'Acceptation du leaser enregistrée.' : 'Refus du leaser enregistré.')
}

export async function refuseRequestAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('decide_requests')
  if (!admin) return DENIED
  const requestId = field(form, 'requestId')
  return run(requestId, () => refuseRequest(workflowDeps(admin), requestId, field(form, 'reason'), field(form, 'clientMessage')),
    'Dossier refusé.')
}

const formRecord = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v).slice(0, 2000)]))

export async function addManualOfferAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('decide_requests')
  if (!admin) return DENIED
  const requestId = field(form, 'requestId')
  return run(requestId, () => addManualOffer(workflowDeps(admin), requestId, parseManualOffer(formRecord(form))),
    'Offre ajoutée : visible sur l\'espace du client, qui est prévenu par email.')
}

export async function offerPresentationAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('decide_requests')
  if (!admin) return DENIED
  return run(field(form, 'requestId'), () => updateOfferPresentation(presentationDeps(admin), field(form, 'offerId'), parseOfferPresentation(formRecord(form))),
    'Offre mise à jour : le client voit la nouvelle présentation sur son espace, aucun email envoyé.')
}

export async function counterOfferAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('decide_requests')
  if (!admin) return DENIED
  return run(field(form, 'requestId'), () => proposeCounterOffer(workflowDeps(admin), field(form, 'offerId'), parseCounterOffer(formRecord(form))),
    'Contre-proposition envoyée : le client est prévenu par email et peut l\'accepter ou la refuser.')
}

// Analyse crédit (agent analyste) : relance à la demande, journalisée dans l'historique du dossier.
export async function creditAnalysisAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('decide_requests')
  if (!admin) return DENIED
  const requestId = field(form, 'requestId')
  let avis = ''
  return run(requestId, async () => {
    const record = await runCreditAnalysis(createAdminClient(), requestId, 'admin')
    avis = opinionInfo(record.avis).label
    await logAdminEvent(admin, { action: 'Analyse crédit relancée', requestId, note: `Avis : ${avis}` })
  }, () => `Analyse mise à jour : ${avis.toLowerCase()}.`)
}

// Démarrage du contrat (leaser_confirmed → active) : la date sert au suivi du partenaire (fin = début + durée).
export async function startContractAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('decide_requests')
  if (!admin) return DENIED
  const requestId = field(form, 'requestId')
  const start = parseStartDate(field(form, 'startDate'))
  if (!isUuid(requestId)) return { ok: false, message: 'Dossier introuvable.' }
  if (!start) return { ok: false, message: 'Date de démarrage invalide.' }
  return run(requestId, async () => {
    const db = createAdminClient()
    await transitionRequest(db, requestId, RS.leaser_confirmed, RS.active, { contract_start_date: start }, 'admin')
    await logAdminEvent(admin, { action: 'contract_started', requestId, after: { contract_start_date: start } })
  }, `Contrat démarré le ${start.split('-').reverse().join('/')}.`)
}

/** Responsable du dossier : reply-to et signature des emails au client. */
export async function setRequestOwnerAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('decide_requests')
  if (!admin) return DENIED
  const requestId = field(form, 'requestId')
  if (!isUuid(requestId)) return { ok: false, message: 'Dossier introuvable.' }
  if (!isServiceRoleConfigured()) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
  const db = createAdminClient()
  const { data: team } = await db.from('admins').select('user_id, name')
  const members = (team ?? []) as { user_id: string; name: string }[]
  let ownerId: string | null
  try {
    ownerId = parseOwnerChoice(form.get('ownerId'), members.map(m => m.user_id))
  } catch (err) {
    if (err instanceof OwnerChoiceError) return { ok: false, message: err.message }
    throw err
  }
  const { error } = await db.from('financing_requests').update({ owner_id: ownerId }).eq('id', requestId)
  if (error) {
    console.error('[responsable]', error)
    return { ok: false, message: 'Enregistrement impossible : la migration du lot 2 est-elle appliquée ?' }
  }
  const name = members.find(m => m.user_id === ownerId)?.name ?? null
  await logAdminEvent(admin, { action: 'Responsable du dossier', requestId, note: name ?? 'Aucun' })
  revalidatePath(`/admin/dossiers/${requestId}`)
  return { ok: true, message: name ? `${name} est responsable du dossier : il reçoit les réponses du client.` : 'Le dossier n’a plus de responsable.' }
}

/**
 * Rattrapage : crée l'affaire HubSpot d'un dossier qui n'en a pas (création refusée par HubSpot, panne). Dossier de
 * l'équipe : avec le contact invité ; dossier soumis en ligne : comme à la soumission. Dossier de partenaire : à la main.
 */
export async function createHubspotDealAction(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await memberWith('decide_requests')
  if (!admin) return DENIED
  const requestId = field(form, 'requestId')
  if (!isUuid(requestId)) return { ok: false, message: 'Dossier introuvable.' }
  if (!isServiceRoleConfigured()) return { ok: false, message: SERVICE_ROLE_MISSING_MESSAGE }
  if (!isHubspotConfigured()) return { ok: false, message: 'HubSpot n’est pas branché sur cet environnement.' }
  const db = createAdminClient()
  const { data } = await db.from('financing_requests').select('status, hubspot_deal_id, invited_email, assisted_at, partner_company_id').eq('id', requestId).maybeSingle()
  const r = data as { status: string; hubspot_deal_id: string | null; invited_email: string | null; assisted_at: string | null; partner_company_id: string | null } | null
  if (!r) return { ok: false, message: 'Dossier introuvable.' }
  if (r.hubspot_deal_id) return { ok: true, message: 'Ce dossier a déjà son affaire.' }
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.everlease.fr'
  if (r.assisted_at && r.invited_email) await ensureAssistedDeal(db, requestId, origin)
  else if (r.partner_company_id) return { ok: false, message: 'Dossier apporté par un partenaire : créez l’affaire dans HubSpot, puis collez son lien.' }
  else if (r.status === RS.draft) return { ok: false, message: 'Brouillon : l’affaire sera créée à la soumission.' }
  else await pushSubmissionToHubspot(db, requestId, origin, null)
  const { data: after1 } = await db.from('financing_requests').select('hubspot_deal_id').eq('id', requestId).maybeSingle()
  revalidatePath(`/admin/dossiers/${requestId}`)
  if (!(after1 as { hubspot_deal_id: string | null } | null)?.hubspot_deal_id) return { ok: false, message: 'HubSpot a refusé la création : réessayez plus tard ou créez l’affaire à la main.' }
  await syncDealStage(db, requestId)
  await logAdminEvent(admin, { requestId, action: 'Affaire HubSpot créée depuis la fiche' })
  return { ok: true, message: 'Affaire créée dans HubSpot.' }
}
