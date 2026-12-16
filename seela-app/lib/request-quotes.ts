// Plusieurs devis par dossier (cadrage validé par Louis le 16/12/2026, cas L'Appart Fitness) : un dossier regroupe
// ses devis pour une seule demande au financeur. Le total du dossier est la somme des lignes cochées des devis
// retenus ; un devis qu'un financeur refuserait s'écarte (ses lignes sont décochées) sans être supprimé.
// Sans dépendance serveur : testable. Lecture et écriture en base : lib/request-quotes-store.ts.
import { OS, RS } from '@/lib/status'

/** Au plus dix devis par dossier : au-delà, c'est un autre dossier. */
export const MAX_QUOTES = 10

export type QuoteDocumentType = 'devis' | 'facture'

export type RequestQuote = {
  id: string
  request_id: string
  position: number
  document_path: string | null
  company_document_id: string | null
  document_type: QuoteDocumentType
  supplier_name: string | null
  supplier_address: string | null
  supplier_siren: string | null
  document_number: string | null
  document_date: string | null
  excluded_at: string | null
  excluded_reason: string | null
  created_at: string
}

export const QUOTE_COLUMNS =
  'id, request_id, position, document_path, company_document_id, document_type, supplier_name, supplier_address, supplier_siren, document_number, document_date, excluded_at, excluded_reason, created_at'

export type QuotedLine = { id?: string; quote_id: string | null; total_price: number | string | null; selected: boolean | null }

const byPosition = (a: RequestQuote, b: RequestQuote) => a.position - b.position || a.created_at.localeCompare(b.created_at)

export const sortQuotes = (quotes: RequestQuote[]) => [...quotes].sort(byPosition)

/** Devis retenus (non écartés), dans l'ordre du dossier. */
export const keptQuotes = (quotes: RequestQuote[]) => sortQuotes(quotes).filter(q => !q.excluded_at)

/** Premier devis retenu : ses références sont recopiées sur le dossier pour le code d'avant les devis multiples. */
export const primaryQuote = (quotes: RequestQuote[]): RequestQuote | null => keptQuotes(quotes)[0] ?? null

const amount = (v: number | string | null) => {
  const n = v == null ? NaN : Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Ligne comptée dans le montant : cochée, et son devis n'est pas écarté (une ligne sans devis compte). */
export function countsInTotal(line: QuotedLine, excluded: Set<string>): boolean {
  return line.selected === true && !(line.quote_id && excluded.has(line.quote_id))
}

/** Montant du dossier : lignes cochées des devis retenus, arrondi au centime. */
export function dossierTotal(quotes: Pick<RequestQuote, 'id' | 'excluded_at'>[], lines: QuotedLine[]): number {
  const excluded = new Set(quotes.filter(q => q.excluded_at).map(q => q.id))
  return Math.round(lines.filter(l => countsInTotal(l, excluded)).reduce((s, l) => s + amount(l.total_price), 0) * 100) / 100
}

/** Montant retenu d'un devis (0 s'il est écarté). */
export function quoteTotal(quote: Pick<RequestQuote, 'id' | 'excluded_at'>, lines: QuotedLine[]): number {
  if (quote.excluded_at) return 0
  return Math.round(lines.filter(l => l.quote_id === quote.id && l.selected === true).reduce((s, l) => s + amount(l.total_price), 0) * 100) / 100
}

/** Références recopiées sur le dossier (financing_requests) : celles du premier devis retenu, ou vides. */
export function primaryMeta(quote: RequestQuote | null) {
  return {
    supplier_name: quote?.supplier_name ?? null,
    supplier_address: quote?.supplier_address ?? null,
    supplier_siren: quote?.supplier_siren ?? null,
    document_number: quote?.document_number ?? null,
    document_date: quote?.document_date ?? null,
  }
}

/** Libellé d'un devis : « Devis n° DV-24117 · Technogym France ». */
export function quoteLabel(q: Pick<RequestQuote, 'document_type' | 'document_number' | 'supplier_name'>): string {
  const kind = q.document_type === 'facture' ? 'Facture' : 'Devis'
  return `${kind}${q.document_number ? ` n° ${q.document_number}` : ''}${q.supplier_name ? ` · ${q.supplier_name}` : ''}`
}

/** Fournisseurs distincts des devis retenus, dans l'ordre. */
export function suppliersOf(quotes: RequestQuote[]): string[] {
  const out: string[] = []
  for (const q of keptQuotes(quotes)) {
    const name = q.supplier_name?.trim()
    if (name && !out.some(n => n.toLowerCase() === name.toLowerCase())) out.push(name)
  }
  return out
}

/** Lignes rangées sous leur devis ; les lignes sans devis connu (anciens dossiers) vont au premier. */
export function linesByQuote<L extends QuotedLine>(quotes: RequestQuote[], lines: L[]): { quote: RequestQuote; lines: L[] }[] {
  const sorted = sortQuotes(quotes)
  const ids = new Set(sorted.map(q => q.id))
  return sorted.map((quote, i) => ({
    quote,
    lines: lines.filter(l => l.quote_id === quote.id || (i === 0 && (!l.quote_id || !ids.has(l.quote_id)))),
  }))
}

/** Position d'un devis ajouté : après les autres. */
export const nextPosition = (quotes: Pick<RequestQuote, 'position'>[]) => quotes.reduce((m, q) => Math.max(m, q.position + 1), 0)

export class QuoteError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

/** Un dossier n'a qu'un type : leasing (devis) ou lease-back (facture). Le matching tranche au niveau du dossier. */
export function assertSameType(quotes: Pick<RequestQuote, 'document_type'>[], type: QuoteDocumentType) {
  const other = quotes.find(q => q.document_type !== type)
  if (other) {
    throw new QuoteError(type === 'facture'
      ? 'Ce dossier finance du matériel à acheter (devis) : une facture de matériel déjà acheté se finance dans un dossier à part.'
      : 'Ce dossier finance du matériel déjà acheté (facture) : un devis se finance dans un dossier à part.')
  }
}

export function assertCanAdd(quotes: RequestQuote[], type: QuoteDocumentType) {
  if (quotes.length >= MAX_QUOTES) throw new QuoteError(`Dix devis au plus par dossier : ouvrez un autre dossier pour la suite.`)
  assertSameType(quotes, type)
}

// Une offre déjà choisie, validée ou confirmée fige le montant
const ENGAGED: string[] = [OS.client_confirmed, OS.seela_validated, OS.leaser_confirmed]
const EDITABLE_AFTER_SUBMIT: string[] = [RS.submitted, RS.offers_available, RS.no_match]

/**
 * L'équipe peut changer les devis d'un dossier tant qu'aucune offre n'est choisie : en préparation, ou transmis
 * avec des offres seulement indicatives. Ensuite, les devis sont figés.
 */
export function quotesEditable(status: string, offers: { status: string | null; selected?: boolean | null }[]): boolean {
  if (status === RS.draft) return true
  if (!EDITABLE_AFTER_SUBMIT.includes(status)) return false
  return !offers.some(o => o.selected || (o.status != null && ENGAGED.includes(o.status)))
}

/** Après un changement de devis sur un dossier transmis : les offres indicatives du matching se recalculent. */
export const needsNewOffers = (status: string) => EDITABLE_AFTER_SUBMIT.includes(status)

/** Réintégrer un devis : ses lignes chiffrées sont recochées (comme à la lecture du devis). */
export const reselectedLineIds = (lines: (QuotedLine & { id: string })[], quoteId: string) =>
  lines.filter(l => l.quote_id === quoteId && amount(l.total_price) > 0).map(l => l.id)

/** Motif d'écart : obligatoire, court. */
export function parseExcludeReason(v: unknown): string {
  const s = typeof v === 'string' ? v.trim().slice(0, 300) : ''
  if (s.length < 3) throw new QuoteError('Indiquez pourquoi ce devis est écarté.')
  return s
}

/**
 * Chemin d'un devis dans le bucket : seulement sous le dossier de son propriétaire, de sa société ou du dossier.
 * Le chemin vient parfois d'une URL écrite par le navigateur (reprise) : il n'est jamais servi sans ce contrôle.
 */
export function quotePathAllowed(path: unknown, owner: { userId: string | null; companyId: string | null; requestId: string }): path is string {
  if (typeof path !== 'string' || !path || path.includes('..') || path.includes('\\') || /%2f|%5c/i.test(path)) return false
  const roots = [owner.userId && `${owner.userId}/`, owner.companyId && `companies/${owner.companyId}/`, `quotes/${owner.requestId}/`].filter((r): r is string => !!r)
  return roots.some(r => path.startsWith(r))
}

/** Dossier de stockage des devis ajoutés par l'équipe. */
export const quoteFolder = (requestId: string) => `quotes/${requestId}/`
