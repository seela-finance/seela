// Pièces du dossier (docs/pieces-et-compte.md) : quelles pièces une société doit fournir, à quel moment,
// et ce qu'il manque avant de transmettre un dossier au financeur. Règles décidées avec Louis le 24/11/2026.
// Sans dépendance serveur : testable. Lecture et écriture en base : lib/pieces-store.ts.

export const PIECE_KINDS = [
  'kbis', 'liasse', 'situation', 'statuts', 'previsionnel', 'releves', 'identite', 'rib',
  // Propres à un dossier (lot 4, lib/dossier.ts) : demandées selon sa situation ou par l'équipe
  'devis', 'plan_financement', 'cv_dirigeant', 'apport', 'facture_origine', 'inscriptions', 'photos', 'caution_identite', 'caution_comptes', 'autre',
] as const
export type PieceKind = (typeof PIECE_KINDS)[number]

/** `dossier` : le profil de la société, avant transmission. `contrat` : après l'accord du financeur, pour la mise en place. */
export type PiecePhase = 'dossier' | 'contrat'

/** Bloc de « Mon profil » où la pièce s'affiche. */
export type PieceGroup = 'societe' | 'comptes' | 'banque' | 'contrat' | 'dossier'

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
  /** Pièce propre à un dossier (rattachée à la pièce demandée), jamais au profil de la société. */
  perRequest?: boolean
}

export const PIECE_INFO: Record<PieceKind, PieceInfo> = {
  kbis: { label: 'Extrait Kbis', hint: 'De moins de 3 mois', why: 'Les financeurs vérifient que la société existe et qui la dirige.', phase: 'dossier', group: 'societe', sensitive: false, validityMonths: 3 },
  statuts: { label: 'Statuts signés', hint: 'Dernière version à jour', why: 'Ils précisent qui peut engager la société.', phase: 'dossier', group: 'societe', sensitive: false, validityMonths: null },
  liasse: { label: 'Liasse fiscale', hint: 'Bilan et compte de résultat', why: 'Vos derniers comptes montrent l’activité et la rentabilité de la société.', phase: 'dossier', group: 'comptes', sensitive: false, validityMonths: null },
  situation: { label: 'Situation comptable intermédiaire', hint: 'De moins de 6 mois', why: 'Elle montre l’année en cours, quand vos derniers comptes datent de plusieurs mois.', phase: 'dossier', group: 'comptes', sensitive: false, validityMonths: 6 },
  previsionnel: { label: 'Prévisionnel', hint: 'Sur 2 ou 3 ans', why: 'Sans comptes clos, le prévisionnel montre ce que la société prévoit.', phase: 'dossier', group: 'comptes', sensitive: false, validityMonths: null },
  releves: { label: 'Relevés des 3 derniers mois', hint: 'Compte principal de la société', why: 'Ils montrent des encaissements réguliers et rassurent le financeur.', phase: 'dossier', group: 'banque', sensitive: false, validityMonths: 3 },
  identite: { label: 'Pièce d’identité du dirigeant', hint: 'Carte d’identité ou passeport, recto verso', why: 'Le financeur en a besoin pour établir le contrat.', phase: 'contrat', group: 'contrat', sensitive: true, validityMonths: null },
  rib: { label: 'RIB', hint: 'Compte prélevé pour les loyers', why: 'Il sert au prélèvement des loyers.', phase: 'contrat', group: 'contrat', sensitive: true, validityMonths: null },
  devis: { label: 'Devis ou facture pro forma', hint: 'Au nom de la société', why: 'Le financeur finance exactement ce qui figure sur le devis.', phase: 'dossier', group: 'dossier', sensitive: false, validityMonths: null, perRequest: true },
  plan_financement: { label: 'Plan de financement', hint: 'Comment l’ensemble du projet est financé', why: 'Pour un montant important, le financeur veut voir comment tout le projet est financé.', phase: 'dossier', group: 'dossier', sensitive: false, validityMonths: null, perRequest: true },
  cv_dirigeant: { label: 'CV du dirigeant', hint: 'Parcours et expérience', why: 'Sans historique de la société, le financeur regarde l’expérience de son dirigeant.', phase: 'dossier', group: 'dossier', sensitive: false, validityMonths: null, perRequest: true },
  apport: { label: 'Apport et financements obtenus', hint: 'Apport personnel, prêts accordés', why: 'Ils montrent que le projet est déjà soutenu.', phase: 'dossier', group: 'dossier', sensitive: false, validityMonths: null, perRequest: true },
  facture_origine: { label: 'Facture d’origine ou expertise du matériel', hint: 'Avec la date d’achat', why: 'Le financeur vérifie la valeur du matériel et son âge.', phase: 'dossier', group: 'dossier', sensitive: false, validityMonths: null, perRequest: true },
  inscriptions: { label: 'État des inscriptions', hint: 'Gages et nantissements, au greffe', why: 'Le matériel ne doit pas déjà servir de garantie à un autre prêteur.', phase: 'dossier', group: 'dossier', sensitive: false, validityMonths: null, perRequest: true },
  photos: { label: 'Photos et numéros de série', hint: 'Une photo par machine, plaque visible', why: 'Elles identifient le matériel repris par le financeur.', phase: 'dossier', group: 'dossier', sensitive: false, validityMonths: null, perRequest: true },
  caution_identite: { label: 'Pièce d’identité de la caution', hint: 'Carte d’identité ou passeport, recto verso', why: 'Le financeur identifie la personne qui se porte caution.', phase: 'dossier', group: 'dossier', sensitive: true, validityMonths: null, perRequest: true },
  caution_comptes: { label: 'Revenus de la caution', hint: 'Dernier avis d’imposition ou comptes', why: 'Le financeur vérifie que la caution peut s’engager.', phase: 'dossier', group: 'dossier', sensitive: false, validityMonths: null, perRequest: true },
  autre: { label: 'Pièce demandée', hint: 'Demandée par notre équipe', why: 'Notre équipe en a besoin pour votre dossier.', phase: 'dossier', group: 'dossier', sensitive: false, validityMonths: null, perRequest: true },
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
  /** Pièce propre à un dossier : la pièce demandée à laquelle elle répond. */
  request_piece_id?: string | null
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

/** Pièces du profil que l'équipe peut déposer à la place du client quand il les a déjà envoyées (par email…). */
export const TEAM_PROFILE_KINDS: PieceKind[] = PIECE_KINDS.filter(k => PIECE_INFO[k].phase === 'dossier' && !PIECE_INFO[k].perRequest)

/**
 * Pièce du profil déposée par l'équipe : une nature du profil, et pour une liasse son exercice (clos au 31/12,
 * jamais l'année en cours). null si la demande ne correspond à rien qu'on puisse ranger.
 */
export function teamProfilePiece(kind: unknown, year: unknown, now = new Date()): { kind: PieceKind; year: number | null; periodEnd: string | null } | null {
  if (!isPieceKind(kind) || !TEAM_PROFILE_KINDS.includes(kind)) return null
  if (kind !== 'liasse') return { kind, year: null, periodEnd: null }
  const y = typeof year === 'string' && /^\d{4}$/.test(year) ? Number(year) : year
  if (typeof y !== 'number' || !Number.isInteger(y) || y < 1990 || y >= now.getUTCFullYear()) return null
  return { kind, year: y, periodEnd: `${y}-12-31` }
}

/** Société de moins de deux ans : on ne connaît que l'année de création, on prend l'année en cours et la précédente. */
export function isYoungCompany(company: PieceCompany, now = new Date()): boolean {
  return company.creation_year != null && company.creation_year >= now.getUTCFullYear() - 1
}

/** Une pièce attendue. Les liasses sont attendues par exercice (`year`). */
export type PieceSlot = { key: string; kind: PieceKind; year: number | null }

export const slot = (kind: PieceKind, year: number | null = null): PieceSlot => ({ key: year ? `${kind}-${year}` : kind, kind, year })

/**
 * Dernier exercice dont la liasse existe. Hypothèse : clôture au 31/12, liasse déposée début mai. De janvier à
 * avril, la dernière liasse disponible est souvent celle de l'avant-dernier exercice, sauf si le client a déjà
 * déposé la plus récente.
 */
export function latestLiasseYear(docs: PieceDoc[] = [], now = new Date()): number {
  const lastClosed = now.getUTCFullYear() - 1
  if (now.getUTCMonth() >= 4) return lastClosed
  return liveDocs(docs).some(d => d.kind === 'liasse' && yearOf(d) === lastClosed) ? lastClosed : lastClosed - 1
}

/**
 * Pièces nécessaires (décision de Louis du 14/12/2026, pour alléger le profil) : la dernière liasse, ou le
 * prévisionnel pour une jeune société. Elles seules comptent dans la jauge et bloquent la transmission. Kbis et
 * statuts ne sont plus demandés : l'identité vient du registre, et l'équipe les demande au cas par cas (lot 4).
 */
export function requiredSlots(company: PieceCompany, phase: PiecePhase, now = new Date(), docs: PieceDoc[] = []): PieceSlot[] {
  if (phase === 'contrat') return [slot('identite'), slot('rib')]
  if (isYoungCompany(company, now)) return [slot('previsionnel')]
  return [slot('liasse', latestLiasseYear(docs, now))]
}

/** Pièces en plus, qui aident à obtenir un accord : situation intermédiaire, relevés, liasse précédente. Jamais bloquantes. */
export function bonusSlots(company: PieceCompany, now = new Date(), docs: PieceDoc[] = []): PieceSlot[] {
  if (isYoungCompany(company, now)) return [slot('releves')]
  const previous = latestLiasseYear(docs, now) - 1
  const withPrevious = company.creation_year == null || previous >= company.creation_year
  return [slot('situation'), slot('releves'), ...(withPrevious ? [slot('liasse', previous)] : [])]
}

/** Natures nécessaires (sans doublon), pour les appels qui ne distinguent pas les exercices. */
export function requiredPieces(company: PieceCompany, phase: PiecePhase, now = new Date()): PieceKind[] {
  return [...new Set(requiredSlots(company, phase, now).map(s => s.kind))]
}

/** `requis` : compte dans la jauge et bloque la transmission. `bonus` : aide à obtenir un accord. `autre` : déposée hors liste. */
export type PieceTier = 'requis' | 'bonus' | 'autre'

export type ChecklistRow = {
  key: string
  kind: PieceKind
  year: number | null
  tier: PieceTier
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
  /** Pièce demandée pour un dossier (lot 4) : le dépôt s'y rattache, l'équipe peut retirer la demande. */
  requestPieceId?: string | null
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
export function liveDocs(docs: PieceDoc[]): PieceDoc[] {
  return docs.filter(d => !d.deleted_at).sort((a, b) => b.created_at.localeCompare(a.created_at))
}

/** Dernier document vivant de chaque nature du profil (un refus laisse la place à un nouveau dépôt). */
export function latestByKind(docs: PieceDoc[]): Map<string, PieceDoc> {
  const map = new Map<string, PieceDoc>()
  for (const d of liveDocs(docs)) if (!d.request_piece_id && !map.has(d.kind)) map.set(d.kind, d)
  return map
}

/**
 * Associe un document à chaque pièce attendue. Une liasse va à son exercice (`period_end`) ; une liasse sans
 * exercice connu (anciens dépôts) prend le plus récent exercice encore libre.
 */
function matchSlots(slots: PieceSlot[], docs: PieceDoc[]): Map<string, PieceDoc> {
  const live = liveDocs(docs).filter(d => !d.request_piece_id)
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

export function rowFor(s: PieceSlot, tier: PieceTier, doc: PieceDoc | null, now: Date): ChecklistRow {
  const info = PIECE_INFO[s.kind]
  const validUntil = doc && doc.status === 'validee' ? pieceValidUntil(doc) : null
  const expired = validUntil != null && validUntil < now.toISOString().slice(0, 10)
  const base = (doc && (PIECE_STATUSES as readonly string[]).includes(doc.status) ? doc.status : 'a_deposer') as PieceRowStatus
  return {
    key: s.key, kind: s.kind, year: s.year, tier,
    label: s.year ? `${info.label} ${s.year}` : info.label,
    hint: s.year ? `Exercice ${s.year} : bilan et compte de résultat` : info.hint,
    why: info.why, group: info.group,
    status: expired ? 'a_mettre_a_jour' : base,
    doc, sensitive: info.sensitive, validUntil, notice: pieceNotice(doc),
  }
}

/** Une ligne par pièce nécessaire, puis en plus, avec son état. Les pièces déposées hors liste (Kbis, statuts…) s'ajoutent. */
export function pieceChecklist(company: PieceCompany, docs: PieceDoc[], phase: PiecePhase, now = new Date()): ChecklistRow[] {
  const required = requiredSlots(company, phase, now, docs)
  const bonus = phase === 'dossier' ? bonusSlots(company, now, docs) : []
  const slots = [...required, ...bonus]
  const found = matchSlots(slots, docs)
  const used = new Set([...found.values()].map(d => d.id))
  const listedKinds = new Set(slots.map(s => s.kind))
  const latest = latestByKind(docs)
  const extra = [...latest.values()]
    .filter(d => !used.has(d.id) && isPieceKind(d.kind) && PIECE_INFO[d.kind].phase === phase && !PIECE_INFO[d.kind].perRequest && !listedKinds.has(d.kind as PieceKind))
    .map(d => slot(d.kind as PieceKind))
  return [
    ...required.map(s => rowFor(s, 'requis', found.get(s.key) ?? null, now)),
    ...bonus.map(s => rowFor(s, 'bonus', found.get(s.key) ?? null, now)),
    ...extra.map(s => rowFor(s, 'autre', latest.get(s.kind) ?? null, now)),
  ]
}

const isDone = (r: ChecklistRow) => r.status === 'validee' || r.status === 'dispensee'

/** Pièces nécessaires de la phase `dossier` qui ne sont ni validées (et à jour) ni dispensées : elles bloquent la transmission. */
export function missingForTransmission(company: PieceCompany, docs: PieceDoc[], now = new Date()): ChecklistRow[] {
  return pieceChecklist(company, docs, 'dossier', now).filter(r => r.tier === 'requis' && !isDone(r))
}

/** « 1 pièce sur 1 » : jauge du profil, bannière du tableau de bord, suivi du partenaire. Pièces nécessaires seulement. */
export function pieceProgress(company: PieceCompany, docs: PieceDoc[], phase: PiecePhase, now = new Date()): { done: number; total: number } {
  const rows = pieceChecklist(company, docs, phase, now).filter(r => r.tier === 'requis')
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
