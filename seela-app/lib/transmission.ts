// Lot 5 « Transmission » (docs/transmission.md) : un dossier part chez chaque financeur par un lien de partage.
// Décision de Louis (15/12/2026) : aucun email automatique vers un financeur. La plateforme crée le lien et
// propose un message ; l'équipe l'envoie de sa boîte puis le note « envoyé », ce qui fait partir les rappels.
// Sans dépendance serveur : testable. Lecture et écriture en base : lib/transmission-store.ts.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { addBusinessDays } from '@/lib/dossier'
import { PIECE_INFO, isPieceKind, type PieceDoc } from '@/lib/pieces'

export const SUBMISSION_STATUSES = ['pending', 'sent', 'accepted', 'more_info', 'refused'] as const
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number]
export const isSubmissionStatus = (v: unknown): v is SubmissionStatus => typeof v === 'string' && (SUBMISSION_STATUSES as readonly string[]).includes(v)

/** Réponses que l'équipe peut noter. */
export const RESPONSES = ['accepted', 'more_info', 'refused'] as const
export type SubmissionResponse = (typeof RESPONSES)[number]
export const isResponse = (v: unknown): v is SubmissionResponse => typeof v === 'string' && (RESPONSES as readonly string[]).includes(v)

export const RESPONSE_LABEL: Record<SubmissionResponse, string> = {
  accepted: 'Accord',
  more_info: 'Complément demandé',
  refused: 'Refus',
}

export const CHANNELS = ['link', 'portal', 'api'] as const
export type Channel = (typeof CHANNELS)[number]
export const CHANNEL_LABEL: Record<Channel, string> = { link: 'Lien de partage', portal: 'Portail du financeur', api: 'API' }

/** Durée d'un lien, prolongeable depuis la fiche. */
export const LINK_DAYS = 30
/** Rappels internes, en jours ouvrés après l'envoi noté par l'équipe. */
export const NOT_OPENED_BUSINESS_DAYS = 2
export const NO_ANSWER_BUSINESS_DAYS = 5

export { CONSENT_TEXT, CONSENT_VERSION } from '@/lib/transmission-text'

// ─── Jeton du lien ────────────────────────────────────────────────────────────
// `<id du lien>.<signature>` : rien de secret n'est stocké en base, et l'équipe peut recopier le lien à tout moment.
// La signature est un HMAC de l'id ; la clé est dérivée d'un secret serveur (lib/transmission-store.ts).

function signature(linkId: string, secret: string): string {
  return createHmac('sha256', secret).update(`share-link:${linkId}`).digest('base64url').slice(0, 32)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function shareToken(linkId: string, secret: string): string {
  if (!secret) throw new Error('Secret des liens absent')
  return `${linkId}.${signature(linkId, secret)}`
}

/** Id du lien si le jeton est authentique, sinon null. */
export function readShareToken(token: unknown, secret: string): string | null {
  if (!secret || typeof token !== 'string' || token.length > 100) return null
  const [id, sig, ...rest] = token.split('.')
  if (rest.length || !id || !sig || !UUID.test(id)) return null
  const expected = Buffer.from(signature(id, secret))
  const given = Buffer.from(sig)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  return id.toLowerCase()
}

// ─── État d'un envoi ──────────────────────────────────────────────────────────

export type ShareLinkRow = { id: string; expires_at: string; revoked_at: string | null; created_at: string }
export type ShareEvent = { link_id: string; kind: 'open' | 'download'; created_at: string; label?: string | null }
export type SubmissionRow = {
  id: string
  request_id: string
  leaser_id: string
  channel: string
  status: string
  sent_at: string | null
  responded_at: string | null
  response_note: string | null
  external_ref: string | null
  credit_note_path: string | null
  credit_note_name: string | null
  share_analysis?: boolean
  created_at: string
}

export const linkActive = (link: ShareLinkRow | null, now = new Date()) =>
  !!link && !link.revoked_at && new Date(link.expires_at) > now

export type Tone = 'neutral' | 'accent' | 'ok' | 'warning' | 'danger'
export type SubmissionView = { label: string; tone: Tone; detail: string }

const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Paris' })
const time = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })
const when = (iso: string) => `${day(iso)} à ${time(iso)}`

/** Ce qu'affiche la rangée d'un financeur : statut et ligne de détail. */
export function submissionView(sub: SubmissionRow, link: ShareLinkRow | null, events: ShareEvent[], now = new Date()): SubmissionView {
  const mine = link ? events.filter(e => e.link_id === link.id) : []
  const opens = mine.filter(e => e.kind === 'open')
  const downloads = mine.filter(e => e.kind === 'download').length
  const lastOpen = opens.map(e => e.created_at).sort().at(-1)

  if (sub.status === 'accepted') return { label: 'Accord', tone: 'ok', detail: `Réponse le ${day(sub.responded_at ?? sub.created_at)}${sub.response_note ? ` · « ${sub.response_note} »` : ''}` }
  if (sub.status === 'refused') return { label: 'Refus', tone: 'danger', detail: `Réponse le ${day(sub.responded_at ?? sub.created_at)}${sub.response_note ? ` · « ${sub.response_note} »` : ''}` }
  if (sub.status === 'more_info') return { label: 'Complément demandé', tone: 'warning', detail: sub.response_note ? `« ${sub.response_note} »` : `Le ${day(sub.responded_at ?? sub.created_at)}` }

  if (sub.channel === 'portal') {
    return sub.status === 'sent'
      ? { label: 'Saisi dans le portail', tone: 'accent', detail: `Le ${day(sub.sent_at!)}${sub.external_ref ? ` · réf. ${sub.external_ref}` : ''}` }
      : { label: 'À saisir dans le portail', tone: 'neutral', detail: 'Saisissez le dossier dans le portail du financeur, puis notez la référence.' }
  }

  if (!link) return { label: 'Prêt', tone: 'neutral', detail: 'Aucun lien créé' }
  if (link.revoked_at) return { label: 'Lien révoqué', tone: 'neutral', detail: `Révoqué le ${day(link.revoked_at)}` }
  const expired = new Date(link.expires_at) <= now
  if (sub.status === 'pending') {
    return expired
      ? { label: 'Lien expiré', tone: 'neutral', detail: `Expiré le ${day(link.expires_at)}, jamais noté envoyé` }
      : { label: 'Lien créé', tone: 'neutral', detail: `Créé le ${day(link.created_at)} · à envoyer puis noter « envoyé »` }
  }
  const parts = [`Envoyé le ${day(sub.sent_at!)}`]
  if (lastOpen) parts.push(`ouvert le ${when(lastOpen)}`)
  if (downloads) parts.push(`${downloads} téléchargement${downloads > 1 ? 's' : ''}`)
  if (expired) return { label: 'Lien expiré', tone: 'warning', detail: `${parts.join(' · ')} · expiré le ${day(link.expires_at)}` }
  if (opens.length) return { label: `Ouvert · ${opens.length} fois`, tone: 'accent', detail: parts.join(' · ') }
  return { label: 'Envoyé', tone: 'neutral', detail: `${parts.join(' · ')} · pas encore ouvert` }
}

// ─── Dossiers à suivre ────────────────────────────────────────────────────────

export type FollowUpKind = 'no_submission' | 'link_missing' | 'link_unsent' | 'not_opened' | 'no_answer' | 'link_expired' | 'more_info'
export type FollowUp = { kind: FollowUpKind; label: string; since: string; action: string }

/** Ce qui attend l'équipe sur un envoi, ou null. Les seuils comptent à partir de l'envoi noté par l'équipe. */
export function submissionFollowUp(
  sub: SubmissionRow & { leaser_name: string },
  link: ShareLinkRow | null,
  events: ShareEvent[],
  now = new Date(),
): FollowUp | null {
  const name = sub.leaser_name
  if (sub.status === 'accepted' || sub.status === 'refused') return null
  if (sub.status === 'more_info') return { kind: 'more_info', label: `${name} : complément demandé`, since: sub.responded_at ?? sub.created_at, action: 'Demander la pièce au client' }
  if (sub.channel === 'portal') {
    if (sub.status === 'pending') return { kind: 'link_missing', label: `${name} : à saisir dans le portail`, since: sub.created_at, action: 'Saisir le dossier' }
    if (sub.sent_at && now >= addBusinessDays(new Date(sub.sent_at), NO_ANSWER_BUSINESS_DAYS)) {
      return { kind: 'no_answer', label: `${name} : pas de réponse`, since: sub.sent_at, action: 'Noter la réponse' }
    }
    return null
  }
  if (sub.status === 'pending') {
    if (!linkActive(link, now)) return { kind: 'link_missing', label: `${name} : lien pas encore créé`, since: sub.created_at, action: 'Créer le lien' }
    return { kind: 'link_unsent', label: `${name} : lien créé, pas noté envoyé`, since: link!.created_at, action: 'Envoyer le lien' }
  }
  if (!sub.sent_at) return null
  if (link && !link.revoked_at && new Date(link.expires_at) <= now) {
    return { kind: 'link_expired', label: `${name} : lien expiré, réponse attendue`, since: link.expires_at, action: 'Prolonger le lien' }
  }
  const sent = new Date(sub.sent_at)
  const opened = !!link && events.some(e => e.link_id === link.id && e.kind === 'open')
  if (!opened && now >= addBusinessDays(sent, NOT_OPENED_BUSINESS_DAYS)) {
    return { kind: 'not_opened', label: `${name} : lien non ouvert`, since: sub.sent_at, action: 'Relancer le contact' }
  }
  if (now >= addBusinessDays(sent, NO_ANSWER_BUSINESS_DAYS)) {
    return { kind: 'no_answer', label: `${name} : pas de réponse`, since: sub.sent_at, action: 'Noter la réponse' }
  }
  return null
}

/** Jours ouvrés écoulés depuis une date (pour la colonne « Depuis »). */
export function businessDaysSince(iso: string, now = new Date()): number {
  let n = 0
  let d = new Date(iso)
  while (addBusinessDays(d, 1) <= now) {
    d = addBusinessDays(d, 1)
    n++
    if (n > 365) break
  }
  return n
}

export function sinceLabel(iso: string, now = new Date()): string {
  const n = businessDaysSince(iso, now)
  if (n === 0) return 'aujourd’hui'
  return `${n} j ouvré${n > 1 ? 's' : ''}`
}

// ─── Pièces montrées au financeur ─────────────────────────────────────────────

/** Pièces du matériel ; tout le reste décrit la société. */
const MATERIEL_KINDS = new Set(['devis', 'facture_origine', 'photos', 'inscriptions'])
/** Jamais transmises au stade de l'étude. */
const NOT_SHARED = new Set(['rib'])

export type SharedDoc = { id: string; label: string; detail: string; path: string; fileName: string | null }
export type SharedDocs = { materiel: SharedDoc[]; societe: SharedDoc[] }

const yearOf = (d: PieceDoc) => (d.period_end ? Number(d.period_end.slice(0, 4)) : null)

/**
 * Pièces validées que le financeur peut télécharger : celles de la société (la plus récente de chaque nature, une
 * liasse par exercice) et celles demandées pour ce dossier. Les pièces d'un autre dossier ne sortent jamais.
 */
export function sharedDocs(docs: PieceDoc[], requestPieceIds: Set<string>, labels: Map<string, string> = new Map()): SharedDocs {
  const out: SharedDocs = { materiel: [], societe: [] }
  const seen = new Set<string>()
  const live = docs.filter(d => !d.deleted_at && d.status === 'validee' && d.path)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  for (const d of live) {
    if (NOT_SHARED.has(d.kind)) continue
    if (d.request_piece_id && !requestPieceIds.has(d.request_piece_id)) continue
    const year = d.kind === 'liasse' ? yearOf(d) : null
    const key = d.request_piece_id ? `rp:${d.request_piece_id}` : `${d.kind}:${year ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    const base = (d.request_piece_id && labels.get(d.request_piece_id)) || (isPieceKind(d.kind) ? PIECE_INFO[d.kind].label : 'Pièce')
    const label = year ? `${base} ${year}` : base
    const detail = `Validée par everlease le ${day(d.reviewed_at ?? d.created_at)}`
    const doc = { id: d.id, label, detail, path: d.path!, fileName: d.file_name }
    if (MATERIEL_KINDS.has(d.kind)) out.materiel.push(doc)
    else out.societe.push(doc)
  }
  const order = ['kbis', 'statuts', 'liasse', 'situation', 'previsionnel', 'releves', 'identite']
  const rank = (doc: SharedDoc) => {
    const kind = live.find(d => d.id === doc.id)?.kind ?? ''
    const i = order.indexOf(kind)
    return i === -1 ? order.length : i
  }
  out.societe.sort((a, b) => rank(a) - rank(b) || b.label.localeCompare(a.label))
  return out
}

// ─── Message proposé ──────────────────────────────────────────────────────────

export type MessageInput = {
  contactName: string | null
  companyName: string
  city: string | null
  legalForm: string | null
  assetLabel: string
  supplierName: string | null
  amount: number | null
  durationMonths: number | null
  pieces: string[]
  /** Note de crédit jointe et lecture d'everlease partagée : le message n'annonce que ce que la page montre. */
  withNote?: boolean
  withAnalysis?: boolean
  link: string
  expiresAt: string
  senderName: string
}

const eur = (n: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(n).replace(/ | /g, ' ') + ' €'

const firstName = (name: string | null) => name?.trim().split(/\s+/)[0] || null

export function leaserSubject(input: Pick<MessageInput, 'companyName' | 'amount' | 'durationMonths'>): string {
  const parts = [`Dossier ${input.companyName}`]
  if (input.amount) parts.push(`${eur(input.amount)} HT${input.durationMonths ? ` sur ${input.durationMonths} mois` : ''}`)
  return parts.join(' : ')
}

/** Message à copier, au vouvoiement ; l'équipe le retouche avant d'envoyer. */
export function leaserMessage(input: MessageInput): string {
  const hello = firstName(input.contactName) ? `Bonjour ${firstName(input.contactName)},` : 'Bonjour,'
  const who = [input.legalForm, input.city].filter(Boolean).join(', ')
  const what = [
    input.assetLabel + (input.supplierName ? ` (${input.supplierName})` : ''),
    input.amount ? `${eur(input.amount)} HT` : null,
    input.durationMonths ? `sur ${input.durationMonths} mois` : null,
  ].filter(Boolean).join(', ')
  const until = new Date(input.expiresAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' })
  const parts = [
    input.withNote ? 'notre note de crédit' : null,
    input.withAnalysis ? 'notre lecture du dossier' : null,
    input.pieces.length ? `les pièces (${input.pieces.join(', ')})` : null,
  ].filter(Boolean) as string[]
  const content = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} et ${parts[parts.length - 1]}` : parts[0] ?? 'le dossier'
  return [
    hello,
    '',
    `Je vous transmets le dossier de ${input.companyName}${who ? ` (${who})` : ''} : ${what}.`,
    '',
    `Tout est sur ce lien : ${content}.`,
    input.link,
    '',
    `Le lien est valable jusqu’au ${until}. Je reste disponible pour toute question.`,
    '',
    input.senderName,
  ].join('\n')
}

/**
 * Lecture d'everlease telle que la voit un financeur : rien qui parle d'un financeur, d'une offre ou d'un taux
 * (la consigne est donnée à l'analyste ; ce filtre rattrape une analyse ancienne ou un écart du modèle).
 */
export function leaserSafeReading(
  r: { synthese: string; points_forts: string[]; points_vigilance: string[] },
  leaserNames: string[],
): { synthese: string; points_forts: string[]; points_vigilance: string[] } {
  const names = leaserNames.map(n => n.trim()).filter(n => n.length >= 3).map(n => n.toLowerCase())
  const banned = /\b(offres?|taux|barèmes?|financeurs?|leasers?|placement|présent(?:er|é) aux)\b/i
  const ok = (t: string) => !banned.test(t) && !names.some(n => t.toLowerCase().includes(n))
  const sentences = r.synthese.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) ?? [r.synthese]
  return {
    synthese: sentences.filter(ok).join('').trim(),
    points_forts: r.points_forts.filter(ok),
    points_vigilance: r.points_vigilance.filter(ok),
  }
}
