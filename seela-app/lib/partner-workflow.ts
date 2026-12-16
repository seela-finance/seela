// Parcours distributeur (docs/parcours-distributeur.md) : un partenaire monte le dossier de son client,
// le client le rejoint depuis un lien reçu par email, puis choisit lui-même l'offre.
// Logique sans dépendance serveur : la base est injectée (lib/partner-store.ts), ce qui la rend testable.
import { createHash, randomBytes } from 'node:crypto'
import { ClientActionError, submitRequest, type ClientStore, type SubmitPayload } from '@/lib/client-workflow'
import { OS, RS } from '@/lib/status'

/** Durée de validité du lien envoyé au client. */
export const INVITATION_DAYS = 30

export type PartnerContext = {
  contactId: string
  companyId: string
  companyName: string
  companySiren: string | null
  partnerEnabled: boolean
}

export type ClientInput = { siren: string; email: string; firstName: string | null; lastName: string | null }

export type Invitation = {
  id: string
  request_id: string
  email: string
  expires_at: string
  accepted_at: string | null
  accepted_by: string | null
  revoked_at: string | null
}

export interface PartnerStore {
  loadPartner(userId: string): Promise<PartnerContext | null>
  /** Société du client par SIREN, créée depuis le registre public si elle n'existe pas. */
  findOrCreateClientCompany(siren: string): Promise<{ id: string; name: string }>
  attachRequest(requestId: string, fields: { company_id: string; partner_company_id: string; partner_contact_id: string }): Promise<void>
  /** Annule les liens encore valables du dossier (renvoi d'une invitation). */
  revokeInvitations(requestId: string): Promise<void>
  createInvitation(values: { request_id: string; email: string; token_hash: string; created_by: string; expires_at: string }): Promise<void>
  loadInvitation(tokenHash: string): Promise<Invitation | null>
  /** Réserve l'invitation (accepted_at encore vide) ; false si un autre compte l'a utilisée entre-temps. */
  markAccepted(invitationId: string, userId: string, at: string): Promise<boolean>
  /** Le dossier passe au client : il en devient propriétaire et lui seul confirme l'offre. */
  handOver(requestId: string, userId: string, at: string): Promise<void>
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const text = (v: unknown, max = 100) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Email du client, normalisé en minuscules. */
export function parseEmail(v: unknown): string {
  const email = typeof v === 'string' ? v.trim().toLowerCase() : ''
  if (!EMAIL.test(email) || email.length > 200) throw new ClientActionError('Email du client invalide.', 400)
  return email
}

/** Client saisi par le partenaire : SIREN (espaces tolérés) et email obligatoires. */
export function parseClientInput(raw: unknown): ClientInput {
  const c = (raw ?? {}) as Record<string, unknown>
  const siren = typeof c.siren === 'string' ? c.siren.replace(/\s+/g, '') : ''
  if (!/^\d{9}$/.test(siren)) throw new ClientActionError('SIREN du client invalide : 9 chiffres.', 400)
  return { siren, email: parseEmail(c.email), firstName: text(c.firstName), lastName: text(c.lastName) }
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
export const newToken = () => randomBytes(32).toString('base64url')

/** Contexte du partenaire connecté ; erreur si sa société n'est pas activée comme partenaire. */
export async function requirePartner(store: PartnerStore, userId: string): Promise<PartnerContext> {
  const partner = await store.loadPartner(userId)
  if (!partner?.partnerEnabled) throw new ClientActionError('Votre société n’est pas activée comme partenaire.', 403)
  return partner
}

/**
 * Soumission par un partenaire : le dossier est transmis comme celui d'un client et rattaché à la société
 * du client (par SIREN). Aucun email au client : notre équipe vérifie d'abord le dossier, puis invite le
 * client quand il manque des éléments ou qu'une offre est prête (lib/dossier-store.ts, prepareForTeam).
 * Idempotent : un dossier déjà soumis ne crée aucun rattachement.
 */
export async function submitAsPartner(
  stores: { partner: PartnerStore; client: ClientStore },
  userId: string,
  requestId: string,
  payload: SubmitPayload,
  client: ClientInput,
): Promise<{ status: 'submitted'; clientCompanyId: string; clientCompanyName: string; partner: PartnerContext } | { status: 'already' }> {
  const partner = await requirePartner(stores.partner, userId)
  assertNotOwnSiren(partner, client.siren)

  const result = await submitRequest(stores.client, userId, requestId, payload)
  if (result === 'already') return { status: 'already' }

  const company = await stores.partner.findOrCreateClientCompany(client.siren)
  await stores.partner.attachRequest(requestId, { company_id: company.id, partner_company_id: partner.companyId, partner_contact_id: partner.contactId })
  return { status: 'submitted', clientCompanyId: company.id, clientCompanyName: company.name, partner }
}

function assertNotOwnSiren(partner: PartnerContext, siren: string) {
  if (partner.companySiren && partner.companySiren === siren) {
    throw new ClientActionError('Indiquez le SIREN de votre client, pas celui de votre société.', 400)
  }
}

// ─── Demande rapide : SIREN et montant, sans devis ───────────────────────────

export const QUICK_DURATIONS = [24, 36, 48, 60] as const

export type QuickRequestInput = ClientInput & {
  amount: number
  durationMonths: number
  assetLabel: string
  notes: string | null
}

/** Montant HT saisi : nombre (ou texte « 12 500,50 »), entre 1 000 € et 10 M€. */
export function parseAmount(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[\s  €]/g, '').replace(',', '.'))
  if (!Number.isFinite(n) || n < 1000) throw new ClientActionError('Montant à financer : 1 000 € HT minimum.', 400)
  if (n > 10_000_000) throw new ClientActionError('Montant à financer : 10 M€ HT maximum.', 400)
  return Math.round(n * 100) / 100
}

/** Demande sans devis, comme sur les portails des loueurs : client (SIREN, email), montant HT, durée, matériel. */
export function parseQuickRequest(raw: unknown): QuickRequestInput {
  const r = (raw ?? {}) as Record<string, unknown>
  const client = parseClientInput(r.client)
  const amount = parseAmount(r.amount)
  const durationMonths = Number(r.durationMonths)
  if (!QUICK_DURATIONS.some(d => d === durationMonths)) throw new ClientActionError('Durée : 24, 36, 48 ou 60 mois.', 400)
  const assetLabel = text(r.assetLabel, 200)
  if (!assetLabel) throw new ClientActionError('Indiquez le matériel à financer.', 400)
  return { ...client, amount, durationMonths, assetLabel, notes: text(r.notes, 1000) }
}

/** Contrôles communs avant la création d'une demande rapide : partenaire activé, SIREN d'un tiers. */
export async function checkQuickRequest(store: PartnerStore, userId: string, input: QuickRequestInput): Promise<PartnerContext> {
  const partner = await requirePartner(store, userId)
  assertNotOwnSiren(partner, input.siren)
  return partner
}

/** État d'un lien, sans rien modifier (page d'invitation). */
export function invitationState(inv: Invitation | null, now = new Date()): 'valid' | 'invalid' | 'expired' | 'accepted' {
  if (!inv || inv.revoked_at) return 'invalid'
  if (inv.accepted_at) return 'accepted'
  if (new Date(inv.expires_at).getTime() < now.getTime()) return 'expired'
  return 'valid'
}

export const sameEmail = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Le client rejoint le dossier : le lien doit être valable et la session ouverte avec l'email invité.
 * Idempotent pour le même compte (double clic, retour arrière). Renvoie l'id du dossier.
 */
export async function acceptInvitation(store: PartnerStore, userId: string, userEmail: string | null, token: string, now = new Date()): Promise<string> {
  const inv = await store.loadInvitation(hashToken(token))
  const state = invitationState(inv, now)
  if (state === 'invalid' || !inv) throw new ClientActionError('Ce lien n’est plus valable. Demandez à votre fournisseur de vous le renvoyer.', 404)
  if (state === 'accepted') {
    if (inv.accepted_by === userId) return inv.request_id
    throw new ClientActionError('Ce lien a déjà été utilisé.', 409)
  }
  if (state === 'expired') throw new ClientActionError('Ce lien a expiré. Demandez à votre fournisseur de vous le renvoyer.', 410)
  if (!sameEmail(inv.email, userEmail)) {
    throw new ClientActionError(`Ce lien est réservé à ${inv.email}. Connectez-vous avec cette adresse.`, 403)
  }

  const at = now.toISOString()
  if (!(await store.markAccepted(inv.id, userId, at))) {
    const again = await store.loadInvitation(hashToken(token))
    if (again?.accepted_by === userId) return inv.request_id
    throw new ClientActionError('Ce lien a déjà été utilisé.', 409)
  }
  await store.handOver(inv.request_id, userId, at)
  return inv.request_id
}

// ─── Tableau de suivi du partenaire ──────────────────────────────────────────

export type PartnerRequestRow = {
  id: string
  status: string
  total_amount: number | string | null
  duration_months: number | null
  created_at: string
  client_joined_at: string | null
  contract_start_date: string | null
  /** Dossier passé par notre équipe (circuit du 16/12/2026) et date de l'invitation du client */
  assisted_at?: string | null
  invited_at?: string | null
  companies: { name: string | null; creation_year?: number | null } | null
  offers: { monthly_payment: number | string | null; duration_months: number | null; status: string; selected: boolean | null }[] | null
  /** Pièces du client (chargées à part) : « 2/3 » dans le suivi, pour que le partenaire relance */
  pieces?: { done: number; total: number } | null
  /** Demandes ouvertes du client sur son contrat : nature et état seulement, jamais le contenu */
  openRequests?: string | null
}

export type PartnerLine = {
  id: string
  clientName: string
  amount: number | null
  monthly: number | null
  /** true si la mensualité est la meilleure offre indicative, pas encore celle choisie par le client */
  monthlyIsIndicative: boolean
  durationMonths: number | null
  statusLabel: string
  stage: PartnerStage
  awaitingClient: boolean
  contractEnd: string | null
  createdAt: string
  pieces: { done: number; total: number } | null
  openRequests: string | null
}

const toNum = (v: number | string | null | undefined) => (v == null || v === '' ? null : Number(v))

/** Fin du contrat = début + durée (mois calendaires), au format AAAA-MM-JJ. */
export function contractEndDate(start: string | null, months: number | null): string | null {
  if (!start || !months || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return null
  const [y, m, d] = start.split('-').map(Number)
  const end = new Date(Date.UTC(y, m - 1 + months, d))
  // 31 janvier + 1 mois : on s'arrête au dernier jour du mois visé, pas au 3 mars
  if (end.getUTCDate() !== d) end.setUTCDate(0)
  return end.toISOString().slice(0, 10)
}

// Libellés vus par le partenaire : l'avancement, sans le détail interne du circuit ni le nom du financeur.
// Un dossier envoyé par le partenaire arrive chez nous en préparation (brouillon « assisté ») : l'équipe le
// vérifie, puis invite le client. Les dossiers d'avant ce circuit (soumis, client invité d'office) restent lisibles.
export type PartnerStage = 'analyse' | 'client' | 'offre' | 'financeur' | 'demarrage' | 'actif' | 'refuse'

export function partnerStage(r: Pick<PartnerRequestRow, 'status' | 'client_joined_at' | 'assisted_at' | 'invited_at'>): { stage: PartnerStage; label: string } {
  const joined = !!r.client_joined_at
  switch (r.status) {
    case RS.draft:
      // En préparation chez nous : vérification, puis client invité (pièces à déposer)
      return r.invited_at || joined ? { stage: 'client', label: 'En attente du client' } : { stage: 'analyse', label: 'En cours d’analyse' }
    case RS.submitted:
    case RS.no_match:
      return !joined && !r.assisted_at ? { stage: 'client', label: 'En attente du client' } : { stage: 'analyse', label: 'En cours d’analyse' }
    case RS.offers_available:
      return joined ? { stage: 'offre', label: 'Offre à valider par le client' } : { stage: 'client', label: 'En attente du client' }
    case RS.counter_offer:
      return { stage: 'offre', label: 'Contre-proposition au client' }
    case RS.offer_selected:
      return { stage: 'financeur', label: 'Offre choisie, en vérification' }
    case RS.seela_validated:
      return { stage: 'financeur', label: 'Transmis au financeur' }
    case RS.leaser_confirmed:
      return { stage: 'demarrage', label: 'Accordé, en attente de démarrage' }
    case RS.active:
      return { stage: 'actif', label: 'Contrat actif' }
    case RS.refused:
      return { stage: 'refuse', label: 'Refusé' }
    default:
      return { stage: 'analyse', label: 'En cours d’analyse' }
  }
}

/** Frise du dossier vue par le partenaire : chaque étape est faite, en cours ou à venir. */
export function partnerTimeline(stage: PartnerStage): { label: string; state: 'done' | 'current' | 'todo' }[] {
  const steps: { key: PartnerStage; label: string }[] = [
    { key: 'analyse', label: 'Analyse par everlease' },
    { key: 'client', label: 'Pièces du client' },
    { key: 'offre', label: 'Offre au client' },
    { key: 'financeur', label: 'Accord du financeur' },
    { key: 'demarrage', label: 'Démarrage du contrat' },
  ]
  if (stage === 'refuse') return steps.map((s, i) => ({ label: i === 0 ? 'Dossier refusé' : s.label, state: i === 0 ? 'current' : 'todo' }))
  const at = stage === 'actif' ? steps.length : steps.findIndex(s => s.key === stage)
  return steps.map((s, i) => ({ label: s.label, state: i < at ? 'done' : i === at ? 'current' : 'todo' }))
}

const PICKED: string[] = [OS.client_confirmed, OS.seela_validated, OS.leaser_confirmed]

export function partnerLine(r: PartnerRequestRow): PartnerLine {
  const offers = r.offers ?? []
  const picked = offers.find(o => o.selected || PICKED.includes(o.status))
  const best = offers
    .filter(o => o.status !== OS.refused && toNum(o.monthly_payment) != null)
    .sort((a, b) => (toNum(a.monthly_payment) ?? 0) - (toNum(b.monthly_payment) ?? 0))[0]
  const shown = picked ?? best
  const { stage, label } = partnerStage(r)
  const durationMonths = shown?.duration_months ?? r.duration_months
  return {
    id: r.id,
    clientName: r.companies?.name ?? 'Client',
    amount: toNum(r.total_amount),
    monthly: toNum(shown?.monthly_payment),
    monthlyIsIndicative: !picked && !!best,
    durationMonths,
    statusLabel: label,
    stage,
    awaitingClient: stage === 'client',
    contractEnd: r.status === RS.active ? contractEndDate(r.contract_start_date, durationMonths) : null,
    createdAt: r.created_at,
    pieces: r.pieces ?? null,
    openRequests: r.openRequests ?? null,
  }
}

/** Date de démarrage saisie par l'équipe : AAAA-MM-JJ réelle, au plus 2 ans en arrière et 1 an en avant. */
export function parseStartDate(v: unknown, today = new Date()): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  const d = new Date(`${v}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null
  const day = 24 * 3600 * 1000
  const t = today.getTime()
  if (d.getTime() < t - 730 * day || d.getTime() > t + 366 * day) return null
  return v
}
