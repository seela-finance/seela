// Lot 4 « Dossier assisté » (docs/dossier-assiste.md, maquette validée par Louis le 14/12/2026) : après l'appel,
// l'équipe crée le dossier, le client reçoit un lien et ne dépose que ce qui manque, avec deux relances au plus.
// Sans dépendance serveur : testable. Lecture et écriture en base : lib/dossier-store.ts.
import {
  isPieceKind, isYoungCompany, latestByKind, liveDocs, pieceChecklist, piecesToDo, PIECE_INFO, rowFor, slot,
  type ChecklistRow, type PieceCompany, type PieceDoc, type PieceKind,
} from '@/lib/pieces'
import { dealUrl, parseDealId } from '@/lib/hubspot-deals'
import { parseQuoteField, selectedAmount, type QuoteLine } from '@/lib/quote-prefill'
import type { DraftMeta } from '@/lib/draft-workflow'

// ─── Situations du dossier ───────────────────────────────────────────────────

export const SITUATIONS = ['gros_montant', 'jeune', 'lease_back', 'occasion', 'caution'] as const
export type Situation = (typeof SITUATIONS)[number]

/** Au-delà, le financeur demande la situation de l'année en cours et un plan de financement. */
export const LARGE_AMOUNT = 100_000

export const SITUATION_INFO: Record<Situation, { label: string; auto: boolean; pieces: PieceKind[] }> = {
  gros_montant: { label: 'Montant supérieur à 100 000 € HT', auto: true, pieces: ['situation', 'plan_financement'] },
  // Le prévisionnel est déjà la pièce nécessaire du profil d'une jeune société
  jeune: { label: 'Société de moins de 2 ans', auto: true, pieces: ['cv_dirigeant', 'apport'] },
  lease_back: { label: 'Lease-back (le client revend un matériel qu’il possède)', auto: false, pieces: ['facture_origine', 'inscriptions', 'photos'] },
  occasion: { label: 'Matériel d’occasion', auto: false, pieces: ['facture_origine'] },
  caution: { label: 'Caution demandée', auto: false, pieces: ['caution_identite', 'caution_comptes'] },
}

export const isSituation = (v: unknown): v is Situation => typeof v === 'string' && (SITUATIONS as readonly string[]).includes(v)

/** Situations cochées d'office : montant au-delà de 100 000 € HT, société de moins de deux ans. */
export function autoSituations(input: { amount: number | null; creationYear: number | null }, now = new Date()): Situation[] {
  const out: Situation[] = []
  if (input.amount != null && input.amount > LARGE_AMOUNT) out.push('gros_montant')
  if (isYoungCompany({ creation_year: input.creationYear }, now)) out.push('jeune')
  return out
}

/** Pièces que les situations ajoutent au dossier, sans doublon (la facture d'origine sert au lease-back comme à l'occasion). */
export function situationPieces(situations: Situation[]): { kind: PieceKind; reason: string }[] {
  const out: { kind: PieceKind; reason: string }[] = []
  for (const s of SITUATIONS.filter(x => situations.includes(x))) {
    for (const kind of SITUATION_INFO[s].pieces) if (!out.some(p => p.kind === kind)) out.push({ kind, reason: PIECE_INFO[kind].why })
  }
  return out
}

/** Pièces que l'équipe peut demander en plus, d'un clic (la pièce « autre » prend un libellé libre). */
export const EXTRA_PIECES: PieceKind[] = ['kbis', 'statuts', 'situation', 'releves', 'cv_dirigeant', 'plan_financement', 'apport', 'facture_origine', 'inscriptions', 'photos', 'caution_identite', 'caution_comptes', 'autre']

// ─── Pièces du dossier ───────────────────────────────────────────────────────

/** Une pièce demandée pour le dossier (table request_pieces). */
export type RequestPiece = {
  id: string
  kind: string
  label: string | null
  reason: string | null
  source: 'situation' | 'equipe'
  removed_at?: string | null
  created_at: string
}

export type DossierChecklist = {
  /** Pièces nécessaires : celle du profil (dernière liasse ou prévisionnel), puis celles du dossier. */
  required: ChecklistRow[]
  /** Pour renforcer le dossier, facultatives (celles du profil qui ne sont pas déjà demandées). */
  bonus: ChecklistRow[]
}

/**
 * Ce que le dossier attend. Une pièce propre au dossier (devis, facture d'origine…) se rattache à la pièce
 * demandée ; une pièce du profil demandée par l'équipe (Kbis, situation…) se lit dans le profil de la société
 * et sert aussi aux dossiers suivants.
 */
export function dossierChecklist(company: PieceCompany, docs: PieceDoc[], pieces: RequestPiece[], now = new Date()): DossierChecklist {
  const profile = pieceChecklist(company, docs, 'dossier', now)
  const profileRequired = profile.filter(r => r.tier === 'requis')
  const latest = latestByKind(docs)
  const live = liveDocs(docs)
  const taken = new Set(profileRequired.map(r => r.kind))

  const asked: ChecklistRow[] = []
  for (const p of pieces.filter(x => !x.removed_at && isPieceKind(x.kind)).sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const kind = p.kind as PieceKind
    const info = PIECE_INFO[kind]
    if (info.perRequest) {
      const doc = live.find(d => d.request_piece_id === p.id) ?? null
      const row = rowFor({ key: `rp-${p.id}`, kind, year: null }, 'requis', doc, now)
      asked.push({ ...row, label: p.label?.trim() || row.label, why: p.reason?.trim() || row.why, requestPieceId: p.id })
    } else if (!taken.has(kind)) {
      // Pièce du profil : une seule ligne par nature, même demandée deux fois
      taken.add(kind)
      const row = rowFor(slot(kind), 'requis', latest.get(kind) ?? null, now)
      asked.push({ ...row, why: p.reason?.trim() || row.why, requestPieceId: p.id })
    }
  }
  const required = [...profileRequired, ...asked]
  // Par emplacement : la liasse 2024 reste « en plus » quand la 2025 est nécessaire. Les pièces déposées hors liste
  // (Kbis, statuts reçus par email…) s'y ajoutent, pour que l'équipe les voie sur le dossier.
  const requiredKeys = new Set(required.map(r => r.key))
  const bonus = profile.filter(r => r.tier !== 'requis' && !requiredKeys.has(r.key))
  return { required, bonus }
}

const isDone = (r: ChecklistRow) => r.status === 'validee' || r.status === 'dispensee'

/** « 1 / 4 pièces validées » : jauge du dossier. Complet quand toutes les pièces nécessaires sont validées ou dispensées. */
export function dossierProgress(list: DossierChecklist): { done: number; total: number; complete: boolean } {
  const done = list.required.filter(isDone).length
  return { done, total: list.required.length, complete: list.required.length > 0 && done === list.required.length }
}

/** Ce que le client a encore à déposer pour ce dossier (une pièce en vérification attend l'équipe). */
export const dossierToDo = (list: DossierChecklist) => piecesToDo(list.required)

// ─── Relances ────────────────────────────────────────────────────────────────

/** Relance 1 après 2 jours ouvrés sans dépôt, relance 2 après 5. Deux au plus. */
export const REMINDER_BUSINESS_DAYS = [2, 5] as const
/** Heure d'envoi : 9 h à Paris (8 h UTC en hiver), le cron passe à 8 h UTC les jours ouvrés. */
export const REMINDER_HOUR_UTC = 8

/** Ajoute des jours ouvrés (lundi à vendredi, sans les jours fériés). */
export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()))
  let left = days
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1)
    const wd = d.getUTCDay()
    if (wd !== 0 && wd !== 6) left--
  }
  return d
}

export type ReminderState = {
  status: string
  invitedAt: string | null
  /** Dernière action du client : compte ouvert depuis le lien, dernier dépôt. */
  lastClientActivityAt: string | null
  reminderCount: number
  pausedAt: string | null
  completedAt: string | null
  /** Pièces que le client a encore à déposer. */
  toDo: number
}

/**
 * Prochaine relance d'un dossier assisté : seulement après l'invitation, tant que le dossier est en préparation,
 * qu'il reste quelque chose à déposer et que le responsable n'a pas mis les relances en pause. Chaque action du
 * client repousse la suivante. null : aucune relance prévue.
 */
export function nextReminder(s: ReminderState): { n: 1 | 2; dueAt: Date } | null {
  if (s.status !== 'draft' || !s.invitedAt || s.pausedAt || s.completedAt || s.toDo === 0) return null
  if (s.reminderCount >= REMINDER_BUSINESS_DAYS.length) return null
  const ref = [s.invitedAt, s.lastClientActivityAt].filter((x): x is string => !!x).sort().at(-1)!
  const day = addBusinessDays(new Date(ref), REMINDER_BUSINESS_DAYS[s.reminderCount])
  day.setUTCHours(REMINDER_HOUR_UTC, 0, 0, 0)
  return { n: (s.reminderCount + 1) as 1 | 2, dueAt: day }
}

/** La relance part au passage du cron qui suit son heure. */
export function reminderDue(s: ReminderState, now = new Date()): 1 | 2 | null {
  const next = nextReminder(s)
  return next && next.dueAt.getTime() <= now.getTime() ? next.n : null
}

// ─── Création par l'équipe ───────────────────────────────────────────────────

export class DossierInputError extends Error {}

export type AssistedInput = {
  siren: string
  contactName: string | null
  email: string
  assetLabel: string
  amount: number
  durationMonths: number
  situations: Situation[]
  /** Pièces ajoutées par l'équipe, avec un motif facultatif montré au client. */
  extras: { kind: PieceKind; label: string | null; reason: string | null }[]
  ownerId: string | null
  hubspotDealUrl: string | null
  /** Affaire HubSpot du dossier (import ou lien collé) : une affaire n'a qu'un dossier. */
  hubspotDealId: string | null
  leaseBack: boolean
  /** Devis lu par Claude : ses lignes (cochées ou non) et ses références. Le montant suit les lignes cochées. */
  quote: { lines: QuoteLine[]; meta: DraftMeta } | null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Montant saisi en français (« 68 000 », « 68000,50 ») : nombre positif, au plus 10 M€. */
export function parseAmount(v: unknown): number | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const n = Number(String(v).replace(/[\s  €]/g, '').replace(',', '.'))
  return Number.isFinite(n) && n > 0 && n <= 10_000_000 ? Math.round(n * 100) / 100 : null
}

/** Lien d'une affaire HubSpot : https sur un domaine hubspot.com seulement. */
export function parseHubspotUrl(v: unknown): string | null {
  const s = text(v, 500)
  if (!s) return null
  try {
    const u = new URL(s)
    if (u.protocol !== 'https:' || !/(^|\.)hubspot\.com$/.test(u.hostname)) throw new Error()
    return u.toString()
  } catch {
    throw new DossierInputError('Le lien HubSpot doit commencer par https://app.hubspot.com/…')
  }
}

/** Affaire importée (id caché) ou lien collé : le lien est gardé tel quel, l'id en est tiré quand c'est une affaire. */
function dealLink(form: FormData): { hubspotDealUrl: string | null; hubspotDealId: string | null } {
  const url = parseHubspotUrl(form.get('hubspotDealUrl'))
  const id = parseDealId(form.get('hubspotDealId')) ?? parseDealId(url)
  return { hubspotDealUrl: url ?? (id ? dealUrl(id) : null), hubspotDealId: id }
}

/** Formulaire « Nouveau dossier » de l'admin. Les situations automatiques s'ajoutent côté serveur. */
export function parseAssistedInput(form: FormData, teamIds: string[]): AssistedInput {
  const siren = String(form.get('siren') ?? '').replace(/\s+/g, '')
  if (!/^\d{9}$/.test(siren)) throw new DossierInputError('SIREN invalide : 9 chiffres.')
  const email = String(form.get('email') ?? '').trim().toLowerCase()
  if (!EMAIL.test(email) || email.length > 200) throw new DossierInputError('Email du contact invalide.')
  const assetLabel = text(form.get('assetLabel'), 200)
  if (!assetLabel) throw new DossierInputError('Indiquez le matériel à financer.')
  const quote = parseQuoteField(form.get('quote'))
  // Devis lu : le montant est celui des lignes cochées, recalculé ici
  const amount = quote ? selectedAmount(quote.lines) : parseAmount(form.get('amount'))
  if (amount == null) throw new DossierInputError(quote ? 'Cochez au moins une ligne chiffrée du devis.' : 'Montant HT invalide.')
  const durationMonths = Number(form.get('durationMonths'))
  if (!Number.isInteger(durationMonths) || durationMonths < 12 || durationMonths > 84) throw new DossierInputError('Durée entre 12 et 84 mois.')

  const situations = form.getAll('situations').filter(isSituation)
  const reason = text(form.get('extraReason'), 300)
  const extras: AssistedInput['extras'] = form.getAll('extras').filter(isPieceKind)
    .filter(k => k !== 'autre').map(kind => ({ kind, label: null, reason }))
  const otherLabel = text(form.get('otherLabel'), 120)
  if (otherLabel) extras.push({ kind: 'autre', label: otherLabel, reason })

  const owner = text(form.get('ownerId'), 60)
  if (owner && !teamIds.includes(owner)) throw new DossierInputError('Responsable inconnu.')
  return {
    siren, email, assetLabel, amount, durationMonths, situations, extras,
    contactName: text(form.get('contactName'), 120),
    ownerId: owner,
    ...dealLink(form),
    leaseBack: situations.includes('lease_back'),
    quote,
  }
}

/**
 * Pièces à créer pour un nouveau dossier : le devis (l'équipe y joint celui reçu, sinon le client le dépose),
 * puis celles des situations, puis les ajouts de l'équipe.
 */
export function initialPieces(input: { situations: Situation[]; extras: AssistedInput['extras'] }): { kind: PieceKind; label: string | null; reason: string | null; source: 'situation' | 'equipe' }[] {
  const out: { kind: PieceKind; label: string | null; reason: string | null; source: 'situation' | 'equipe' }[] = [
    { kind: 'devis', label: null, reason: null, source: 'situation' },
    ...situationPieces(input.situations).map(p => ({ kind: p.kind, label: null, reason: null, source: 'situation' as const })),
  ]
  for (const e of input.extras) {
    if (e.kind !== 'autre' && out.some(p => p.kind === e.kind)) continue
    out.push({ kind: e.kind, label: e.label, reason: e.reason, source: 'equipe' })
  }
  return out
}

/** Minutes estimées pour ce qui reste à déposer. */
export const minutesFor = (count: number) => count * 2
