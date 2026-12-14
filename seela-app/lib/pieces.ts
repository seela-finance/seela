// Pièces du dossier (docs/pieces-et-compte.md) : quelles pièces une société doit fournir, à quel moment,
// et ce qu'il manque avant de transmettre un dossier au financeur. Règles décidées avec Louis le 24/11/2026.
// Sans dépendance serveur : testable. Lecture et écriture en base : lib/pieces-store.ts.

export const PIECE_KINDS = ['kbis', 'liasse', 'situation', 'statuts', 'previsionnel', 'releves', 'identite', 'rib'] as const
export type PieceKind = (typeof PIECE_KINDS)[number]

/** `dossier` : le profil de la société, avant transmission. `contrat` : après l'accord du financeur, pour la mise en place. */
export type PiecePhase = 'dossier' | 'contrat'

/** Bloc de « Mon profil » où la pièce s'affiche. */
export type PieceGroup = 'societe' | 'comptes' | 'banque' | 'contrat'

type PieceInfo = {
  label: string
  hint: string
  /** Pourquoi on la demande, dit au client dans « À faire ». */
  why: string
  phase: PiecePhase
  group: PieceGroup
  sensitive: boolean
  /** Durée de validité en mois à partir de la date de la pièce ; null : pas de péremption. */
  validityMonths: number | null
}

export const PIECE_INFO: Record<PieceKind, PieceInfo> = {
  kbis: { label: 'Extrait Kbis', hint: 'De moins de 3 mois', why: 'Les financeurs vérifient que la société existe et qui la dirige.', phase: 'dossier', group: 'societe', sensitive: false, validityMonths: 3 },
  statuts: { label: 'Statuts signés', hint: 'Dernière version à jour', why: 'Ils précisent qui peut engager la société.', phase: 'dossier', group: 'societe', sensitive: false, validityMonths: null },
  liasse: { label: 'Liasse fiscale', hint: 'Bilan et compte de résultat', why: 'Vos derniers comptes montrent l’activité et la rentabilité de la société.', phase: 'dossier', group: 'comptes', sensitive: false, validityMonths: null },
  situation: { label: 'Situation comptable intermédiaire', hint: 'De moins de 6 mois', why: 'Votre dernier exercice est clos depuis plus de 6 mois : les financeurs veulent voir l’année en cours.', phase: 'dossier', group: 'comptes', sensitive: false, validityMonths: 6 },
  previsionnel: { label: 'Prévisionnel', hint: 'Sur 2 ou 3 ans', why: 'Sans comptes clos, le prévisionnel montre ce que la société prévoit.', phase: 'dossier', group: 'comptes', sensitive: false, validityMonths: null },
  releves: { label: 'Relevés des 3 derniers mois', hint: 'Compte principal de la société', why: 'Ils montrent les encaissements réguliers de la société.', phase: 'dossier', group: 'banque', sensitive: false, validityMonths: 3 },
  identite: { label: 'Pièce d’identité du dirigeant', hint: 'Carte d’identité ou passeport, recto verso', why: 'Le financeur en a besoin pour établir le contrat.', phase: 'contrat', group: 'contrat', sensitive: true, validityMonths: null },
  rib: { label: 'RIB', hint: 'Compte prélevé pour les loyers', why: 'Il sert au prélèvement des loyers.', phase: 'contrat', group: 'contrat', sensitive: true, validityMonths: null },
}

/** Temps estimé pour déposer une pièce, affiché au client. */
export const MINUTES_PER_PIECE = 2

export const PIECE_STATUSES = ['en_verification', 'validee', 'refusee', 'dispensee'] as const
export type PieceStatus = (typeof PIECE_STATUSES)[number]
/** État affiché : les statuts en base, plus « à déposer » (rien) et « à mettre à jour » (validée mais périmée). */
export type PieceRowStatus = PieceStatus | 'a_deposer' | 'a_mettre_a_jour'

export const PIECE_STATUS_LABEL: Record<PieceRowStatus, string> = {
  a_deposer: 'À déposer',
  a_mettre_a_jour: 'À mettre à jour',
  en_verification: 'En vérification',
  validee: 'Validée',
  refusee: 'Refusée',
  dispensee: 'Non requise',
}

/** Après la décision du financeur, les pièces sensibles sont effacées passé ce délai. */
export const SENSITIVE_RETENTION_DAYS = 30

/** Lecture d'une pièce par Claude à son dépôt (company_documents.ai_check). Indicative : l'équipe tranche. */
export type PieceCheck = {
  /** La nature attendue est bien celle du fichier ; null : impossible à dire. */
  kind_ok: boolean | null
  company_ok: boolean | null
  period_ok: boolean | null
  /** Ce que Claude a lu, en une ligne (« Liasse fiscale · exercice clos le 31/12/2024 »). */
  summary: string | null
  /** Problèmes, en phrases courtes pour le client. */
  issues: string[]
  /** Motif proposé à l'équipe si elle refuse. */
  suggested_note: string | null
  /** Montants lus (liasse, situation), pour l'équipe. */
  revenue?: number | null
  net_result?: number | null
}

export type PieceDoc = {
  id: string
  kind: string
  status: string
  path: string | null
  file_name: string | null
  review_note: string | null
  created_at: string
  reviewed_at: string | null
  deleted_at?: string | null
  /** Fin de la période couverte (exercice, mois du relevé) ou date de la pièce (Kbis). */
  period_end?: string | null
  valid_until?: string | null
  ai_check?: PieceCheck | null
}

export type PieceCompany = { creation_year: number | null }

/**
 * Dossier de stockage des pièces d'une société (bucket privé `documents`) : rangées par société depuis le lot 2,
 * pour que l'équipe puisse déposer à la place du client. Les pièces déjà déposées restent sous `<user_id>/pieces/`.
 */
export function pieceFolder(companyId: string): string {
  return `companies/${companyId}/pieces/`
}

/** Chemin accepté pour une pièce déposée par le client : sa société, ou son ancien dossier personnel. */
export function isAcceptedPiecePath(path: unknown, owner: { userId: string; companyId: string }): boolean {
  if (typeof path !== 'string' || path.includes('..') || path.includes('\\')) return false
  return path.startsWith(pieceFolder(owner.companyId)) || path.startsWith(`${owner.userId}/pieces/`)
}

export const isPieceKind = (v: unknown): v is PieceKind => typeof v === 'string' && (PIECE_KINDS as readonly string[]).includes(v)

/** Société de moins de deux ans : on ne connaît que l'année de création, on prend l'année en cours et la précédente. */
export function isYoungCompany(company: PieceCompany, now = new Date()): boolean {
  return company.creation_year != null && company.creation_year >= now.getUTCFullYear() - 1
}

/** Une pièce attendue. Les liasses sont attendues par exercice (`year`). */
export type PieceSlot = { key: string; kind: PieceKind; year: number | null }

const slot = (kind: PieceKind, year: number | null = null): PieceSlot => ({ key: year ? `${kind}-${year}` : kind, kind, year })

/**
 * Pièces attendues pour une phase (cadrage plateforme, lot 3). Hypothèse : exercice clos au 31/12. Les deux
 * dernières liasses, une situation intermédiaire passé le 30 juin, les relevés des trois derniers mois. Une jeune
 * société remplace ses comptes par un prévisionnel. L'équipe peut dispenser une pièce.
 */
export function requiredSlots(company: PieceCompany, phase: PiecePhase, now = new Date()): PieceSlot[] {
  if (phase === 'contrat') return [slot('identite'), slot('rib')]
  if (isYoungCompany(company, now)) return [slot('kbis'), slot('statuts'), slot('previsionnel'), slot('releves')]
  const lastClosed = now.getUTCFullYear() - 1
  const years = [lastClosed, lastClosed - 1].filter(y => company.creation_year == null || y >= company.creation_year)
  const afterJune = now.getUTCMonth() >= 6
  return [slot('kbis'), slot('statuts'), ...years.map(y => slot('liasse', y)), ...(afterJune ? [slot('situation')] : []), slot('releves')]
}

/** Natures attendues (sans doublon), pour les appels qui ne distinguent pas les exercices. */
export function requiredPieces(company: PieceCompany, phase: PiecePhase, now = new Date()): PieceKind[] {
  return [...new Set(requiredSlots(company, phase, now).map(s => s.kind))]
}

export type ChecklistRow = {
  key: string
  kind: PieceKind
  year: number | null
  label: string
  hint: string
  why: string
  group: PieceGroup
  status: PieceRowStatus
  doc: PieceDoc | null
  sensitive: boolean
  /** Date limite de validité (AAAA-MM-JJ), si la pièce périme. */
  validUntil: string | null
  /** Ce que Claude a signalé au dépôt, à montrer au client tant que l'équipe n'a pas tranché. */
  notice: string | null
}

const yearOf = (d: PieceDoc) => (d.period_end ? Number(d.period_end.slice(0, 4)) : null)

function addMonths(isoDate: string, months: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + months)
  return d.toISOString().slice(0, 10)
}

/** Date limite d'une pièce : enregistrée par l'équipe ou Claude, sinon date de la pièce (ou du dépôt) plus sa durée. */
export function pieceValidUntil(doc: PieceDoc): string | null {
  if (doc.valid_until) return doc.valid_until.slice(0, 10)
  const months = isPieceKind(doc.kind) ? PIECE_INFO[doc.kind].validityMonths : null
  if (months == null) return null
  return addMonths(doc.period_end ?? doc.created_at, months)
}

/** Message de la lecture de Claude pour le client : seulement s'il a vu un problème et que la pièce attend l'équipe. */
export function pieceNotice(doc: PieceDoc | null): string | null {
  if (!doc || doc.status !== 'en_verification' || !doc.ai_check) return null
  return doc.ai_check.issues?.length ? doc.ai_check.issues.join(' ') : null
}

/** Documents vivants, du plus récent au plus ancien. */
function liveDocs(docs: PieceDoc[]): PieceDoc[] {
  return docs.filter(d => !d.deleted_at).sort((a, b) => b.created_at.localeCompare(a.created_at))
}

/** Dernier document vivant de chaque nature (un refus laisse la place à un nouveau dépôt). */
export function latestByKind(docs: PieceDoc[]): Map<string, PieceDoc> {
  const map = new Map<string, PieceDoc>()
  for (const d of liveDocs(docs)) if (!map.has(d.kind)) map.set(d.kind, d)
  return map
}

/**
 * Associe un document à chaque pièce attendue. Une liasse va à son exercice (`period_end`) ; une liasse sans
 * exercice connu (anciens dépôts) prend le plus récent exercice encore libre.
 */
function matchSlots(slots: PieceSlot[], docs: PieceDoc[]): Map<string, PieceDoc> {
  const live = liveDocs(docs)
  const found = new Map<string, PieceDoc>()
  for (const s of slots) {
    const doc = s.year ? live.find(d => d.kind === s.kind && yearOf(d) === s.year) : live.find(d => d.kind === s.kind)
    if (doc) found.set(s.key, doc)
  }
  const unplaced = live.filter(d => d.kind === 'liasse' && yearOf(d) == null)
  const seen = new Set<string>()
  for (const s of slots.filter(x => x.kind === 'liasse' && !found.has(x.key))) {
    const doc = unplaced.find(d => !seen.has(d.id))
    if (doc) { found.set(s.key, doc); seen.add(doc.id) }
  }
  return found
}

function rowFor(s: PieceSlot, doc: PieceDoc | null, now: Date): ChecklistRow {
  const info = PIECE_INFO[s.kind]
  const validUntil = doc && doc.status === 'validee' ? pieceValidUntil(doc) : null
  const expired = validUntil != null && validUntil < now.toISOString().slice(0, 10)
  const base = (doc && (PIECE_STATUSES as readonly string[]).includes(doc.status) ? doc.status : 'a_deposer') as PieceRowStatus
  return {
    key: s.key, kind: s.kind, year: s.year,
    label: s.year ? `${info.label} ${s.year}` : info.label,
    hint: s.year ? `Exercice ${s.year} : bilan et compte de résultat` : info.hint,
    why: info.why, group: info.group,
    status: expired ? 'a_mettre_a_jour' : base,
    doc, sensitive: info.sensitive, validUntil, notice: pieceNotice(doc),
  }
}

/** Une ligne par pièce attendue, avec son état. Les pièces déposées hors liste (ex. liasse d'une jeune société) s'ajoutent. */
export function pieceChecklist(company: PieceCompany, docs: PieceDoc[], phase: PiecePhase, now = new Date()): ChecklistRow[] {
  const slots = requiredSlots(company, phase, now)
  const found = matchSlots(slots, docs)
  const used = new Set([...found.values()].map(d => d.id))
  const requiredKinds = new Set(slots.map(s => s.kind))
  const extra = [...latestByKind(docs).values()]
    .filter(d => !used.has(d.id) && isPieceKind(d.kind) && PIECE_INFO[d.kind].phase === phase && !requiredKinds.has(d.kind as PieceKind))
    .map(d => slot(d.kind as PieceKind, d.kind === 'liasse' ? yearOf(d) : null))
  return [...slots.map(s => rowFor(s, found.get(s.key) ?? null, now)), ...extra.map(s => rowFor(s, latestByKind(docs).get(s.kind) ?? null, now))]
}

const isDone = (r: ChecklistRow) => r.status === 'validee' || r.status === 'dispensee'

/** Pièces attendues de la phase `dossier` qui ne sont ni validées (et à jour) ni dispensées : elles bloquent la transmission. */
export function missingForTransmission(company: PieceCompany, docs: PieceDoc[], now = new Date()): ChecklistRow[] {
  const keys = new Set(requiredSlots(company, 'dossier', now).map(s => s.key))
  return pieceChecklist(company, docs, 'dossier', now).filter(r => keys.has(r.key) && !isDone(r))
}

/** « 2 pièces sur 3 » : jauge du profil, bannière du tableau de bord, suivi du partenaire. */
export function pieceProgress(company: PieceCompany, docs: PieceDoc[], phase: PiecePhase, now = new Date()): { done: number; total: number } {
  const keys = new Set(requiredSlots(company, phase, now).map(s => s.key))
  const rows = pieceChecklist(company, docs, phase, now).filter(r => keys.has(r.key))
  return { done: rows.filter(isDone).length, total: rows.length }
}

/** Ce que le client a à faire : rien de déposé, refusé ou périmé (une pièce en vérification attend l'équipe). */
export function piecesToDo(rows: ChecklistRow[]): ChecklistRow[] {
  return rows.filter(r => r.status === 'a_deposer' || r.status === 'refusee' || r.status === 'a_mettre_a_jour')
}

/** Libellés des pièces manquantes, pour un message. */
export const pieceLabels = (rows: Pick<ChecklistRow, 'label'>[]) => rows.map(r => r.label).join(', ')

export type DecidedRequest = { company_id: string | null; status: string; updated_at: string }

/**
 * Pièces sensibles à effacer : celles d'une société dont le dernier dossier a été tranché par le financeur
 * (accepté, actif ou refusé) depuis plus de 30 jours, sans autre dossier encore en cours.
 */
export function sensitiveDocsToPurge(docs: PieceDoc[], docCompany: (d: PieceDoc) => string, requests: DecidedRequest[], now = new Date()): PieceDoc[] {
  const limit = now.getTime() - SENSITIVE_RETENTION_DAYS * 24 * 3600 * 1000
  const DECIDED = ['leaser_confirmed', 'active', 'refused']
  const OPEN = ['submitted', 'offers_available', 'no_match', 'offer_selected', 'counter_offer', 'seela_validated']
  return docs.filter(d => {
    if (d.deleted_at || !isPieceKind(d.kind) || !PIECE_INFO[d.kind].sensitive) return false
    const mine = requests.filter(r => r.company_id === docCompany(d))
    if (mine.some(r => OPEN.includes(r.status))) return false
    const decided = mine.filter(r => DECIDED.includes(r.status)).map(r => new Date(r.updated_at).getTime())
    return decided.length > 0 && Math.max(...decided) < limit
  })
}
